import express from "express";
import * as chain from "./aptos.js";
import { DatabaseSync } from "node:sqlite";
import {
  randomUUID,
  createHash,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { printArt } from "./prints.js";
import { createShelbyUploader } from "../../src/upload/uploadPipeline.js";
import { getShelbyContext } from "../../src/shelby/client.js";
import {
  active,
  meta,
  profile,
  rules,
  template,
  terms,
  type State,
  type Terms,
  type Grant,
} from "../src/rights.js";
import { fileURLToPath } from "node:url";
const db = new DatabaseSync(
  process.env.NODE_ENV === "test"
    ? ":memory:"
    : fileURLToPath(new URL("../../data/creative.sqlite", import.meta.url)),
);
db.exec(
  "CREATE TABLE IF NOT EXISTS records(data TEXT);CREATE TABLE IF NOT EXISTS images(id TEXT PRIMARY KEY, original BLOB, preview BLOB)",
);
db.exec(
  "CREATE TABLE IF NOT EXISTS operations(id TEXT PRIMARY KEY,data TEXT NOT NULL)",
);
const uid = randomUUID,
  now = () => new Date().toISOString();
const digest = (data: Buffer | string) =>
  createHash("sha256").update(data).digest("hex");
function publish(t: Terms) {
  return { ...t, date: now(), hash: digest(JSON.stringify(t)) };
}
type Registry = Omit<State, "me" | "events" | "shelby"> & {
  users: { id: string; email: string; key: string; wallet?: string }[];
  history: { who: string; art: string; message: string }[];
};
function read(): Registry {
  const row = db.prepare("SELECT data FROM records").get();
  return row
    ? JSON.parse(String(row.data))
    : { artists: [], works: [], grants: [], users: [], history: [] };
}
function save(s: Registry) {
  db.prepare("INSERT OR REPLACE INTO records(rowid,data) VALUES(1,?)").run(
    JSON.stringify(s),
  );
}
if (!read().works.length) {
  const s = read();
  for (const [i, title] of [
    "Beyond the Ridge",
    "Solar Bloom",
    "Interference",
    "Still Valley",
    "After Hours",
    "Counterpoint",
  ].entries()) {
    const id = "print-" + i,
      owner = "edition-" + (i % 3),
      bytes = await printArt(i);
    if (i < 3)
      s.artists.push({
        id: owner,
        name: ["Studio North", "Forma Press", "Line Studies"][i]!,
        bio: "Illustrative demo portfolio",
        url: "",
      });
    db.prepare("INSERT OR REPLACE INTO images VALUES(?,?,?)").run(
      id,
      null,
      bytes,
    );
    const t = template([
      "Personal",
      "Website",
      "Printing",
      ...(i % 2 ? ["Commercial"] : []),
    ]);
    s.works.push({
      id,
      title,
      owner,
      date: now(),
      hash: digest(bytes),
      file: "JPEG · 1400 × 1100",
      storage: "Demo print",
      versions: [publish(t)],
      demo: true,
      category: i % 3 ? "Abstract" : "Landscape",
      created: now().slice(0, 10),
      description:
        "A generative screen print from the MUSEMARK sample collection.",
      tags: "print, generative",
      disclosure: "AI-assisted",
      details: "Code-generated demonstration",
      parent: i === 3 ? "print-0" : "",
      relation: i === 3 ? "Color edition" : "",
    });
  }
  save(s);
}
const sessions = new Map<
  string,
  { id: string; end: number; verified?: string }
>();
const enabled =
  process.env.NODE_ENV !== "test" && process.env.CREATIVE_SHELBY === "1";
export const creative = express.Router();
let lastWrite = 0;
creative.get("/chain/:id", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const a = read().works.find((w) => w.id === req.params.id);
  if (!enabled || !a?.storage.includes("Shelby"))
    return void res.json({ status: "No configured Shelby record" });
  try {
    const { client, env } = getShelbyContext();
    const metadata = await client.coordination.getObjectBlobMetadata({
      account: env.accountAddress,
      name: "art/" + a.id,
    });
    if (!metadata) return void res.json({ status: "No on-chain object found" });
    const row = db.prepare("SELECT preview FROM images WHERE id=?").get(a.id)!;
    const manifest = Buffer.from(
      JSON.stringify({
        id: a.id,
        hash: a.hash,
        previewHash: digest(Buffer.from(row.preview as Uint8Array)),
        preview: a.storage.includes("preview manifest")
          ? Buffer.from(row.preview as Uint8Array).toString("base64")
          : undefined,
      }),
    );
    const root = await createShelbyUploader().computeMerkleRoot(manifest);
    const matches =
      Buffer.from(metadata.blob.content.blobCommitment).toString("hex") ===
      root.toLowerCase().replace(/^0x/, "");
    res.json({
      status:
        metadata.blob.state.kind +
        " · manifest commitment " +
        (matches ? "matches" : "mismatch") +
        " · UID " +
        metadata.uid,
    });
  } catch {
    res.json({ status: "Shelby lookup unavailable" });
  }
});
creative.get("/image/:id", (req, res) => {
  if (!read().works.some((w) => w.id === req.params.id))
    return void res.sendStatus(404);
  const image = db
    .prepare("SELECT preview FROM images WHERE id=?")
    .get(req.params.id);
  if (!image) return void res.sendStatus(404);
  res.type("jpeg").send(Buffer.from(image.preview as Uint8Array));
});
function check(ok: unknown, msg = "Unavailable or unauthorized"): asserts ok {
  if (!ok) throw Error(msg);
}
creative.use(express.json({ limit: "12mb" }));
creative.use(async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const token =
      req.headers.cookie?.match(/(?:^|; *)studio=([a-f0-9-]+)/)?.[1] || "";
    const session = sessions.get(token);
    let me = session && session.end > Date.now() ? session.id : "";
    let s = read();
    const b = req.body || {},
      action = req.path.slice(1);
    function event(who: string, art: string, message: string) {
      s.history.unshift({ who, art, message: now() + " · " + message });
    }
    if (req.method === "GET") {
      if (action === "proof") {
        try {
          res.json(await chain.proof(db, s, String(req.query.id)));
        } catch {
          res.status(503).json({ error: "Ledger lookup unavailable" });
        }
        return;
      }
      const linked = s.users.find((u) => u.id === me)?.wallet;
      const ops = chain
        .journal(db)
        .filter(
          (o) =>
            o.status === "Confirmed" && o.contract === chain.config.contract,
        );
      const lookup = ops.find((o) => o.hash === req.query.id);
      const g = s.grants.find(
        (x) =>
          x.id === (lookup?.reference ?? req.query.id) && x.status === "Issued",
      );
      res.json({
        chain: {
          ...chain.config,
          linked,
          verified: me && session?.verified,
          transactions: chain.history(db, me),
          lookup: lookup?.work,
          registered: ops.filter((o) => o.kind === 0).map((o) => o.work),
          published: ops
            .filter((o) => o.kind === 1)
            .map((o) => o.work + "/" + o.version),
        },
        artists: s.artists,
        works: s.works.map((w) =>
          w.demo
            ? {
                ...w,
                description:
                  "A generative screen print from the MUSEMARK sample collection.",
              }
            : w,
        ),
        me,
        shelby: enabled,
        grants: s.grants.filter(
          (x) =>
            x.user === me ||
            s.works.some((a) => a.owner === me && a.id === x.art),
        ),
        events: s.history
          .filter((x) => x.who === me && me)
          .map((x) => x.message),
        timeline: s.history.filter((x) => !x.who),
        record: g && { ...g, user: undefined, note: undefined },
      });
      return;
    }
    check(
      req.method === "POST" &&
        req.get("X-Studio") === "1" &&
        req.is("application/json"),
    );
    let result = "";
    if (action === "logout") {
      sessions.delete(token);
      res.clearCookie("studio");
    } else if (action === "join" || action === "login") {
      const email = z.email().max(254).parse(b.email).toLowerCase(),
        password = z.string().min(10).max(128).parse(b.password);
      let user = s.users.find((u) => u.email === email);
      if (action === "join") {
        check(!user, "Account already exists");
        me = uid();
        s.users.push({
          email,
          id: me,
          key: scryptSync(password, me, 64).toString("hex"),
        });
        s.artists.push({ ...profile.parse(b), id: me });
      } else {
        check(
          user &&
            timingSafeEqual(
              Buffer.from(user.key, "hex"),
              scryptSync(password, user.id, 64),
            ),
          "Check email and password",
        );
        me = user.id;
      }
      const key = uid();
      sessions.set(key, { id: me, end: Date.now() + 86400000 });
      res.cookie("studio", key, {
        httpOnly: true,
        sameSite: "strict",
        secure: req.secure,
      });
    } else {
      check(me, "Sign in to continue");
      const account = s.users.find((u) => u.id === me)!;
      if (action === "disconnect" && session) {
        delete session.verified;
        res.json({});
        return;
      }
      if (action === "challenge") {
        const wallet = chain.address(b.wallet);
        check(
          !account.wallet || account.wallet === wallet,
          "This account is bound to a different wallet",
        );
        res.json(
          chain.challenge(token, me, wallet, req.get("Origin") || req.hostname),
        );
        return;
      }
      if (action === "link") {
        const wallet = await chain.authenticate(
          token,
          b.signature,
          b.publicKey,
          b.ethereumAddress,
        );
        s = read();
        const current = s.users.find((u) => u.id === me)!;
        check(
          session &&
            sessions.get(token) === session &&
            (!current.wallet || current.wallet === wallet) &&
            !s.users.some((u) => u.id !== me && u.wallet === wallet),
          "Wallet already linked or session expired",
        );
        current.wallet = wallet;
        session.verified = wallet;
        save(s);
        res.json({ wallet });
        return;
      }
      if (action === "cancel") {
        chain.cancelled(db, me, b.op, b.rejected === true);
        res.json({});
        return;
      }
      if (action === "confirm") {
        await chain.reconcile(db, me, b.op, b.hash, read, (x) =>
          save(x as Registry),
        );
        res.json({ result: "" });
        return;
      }
      const signing = [
        "register",
        "anchor",
        "backfill",
        "publish",
        "accept",
        "approve",
        "reject",
        "retry",
      ].includes(action);
      const sender = account.wallet || "";
      if (signing) {
        check(
          sender && session?.verified === sender,
          "Verify your linked Testnet wallet first",
        );
        await chain.ready();
        s = read();
        if (action === "retry") {
          res.json({ operation: chain.retry(db, me, sender, b.op) });
          return;
        }
        const ops = chain
          .journal(db)
          .filter(
            (o) =>
              o.work === b.id &&
              o.contract === chain.config.contract &&
              o.status === "Confirmed",
          );
        const work = s.works.find((w) => w.id === b.id);
        if (action === "anchor") {
          check(work && work.owner === me && !work.demo && !ops.length);
          const row = db
            .prepare("SELECT original FROM images WHERE id=?")
            .get(work.id);
          check(
            row &&
              digest(Buffer.from(row.original as Uint8Array)) === work.hash,
            "Original unavailable or changed",
          );
          res.json({
            result: "",
            operation: chain.stage(
              db,
              me,
              sender,
              sender,
              sender,
              work,
              undefined,
              true,
            ),
          });
          return;
        }
        if (action !== "register")
          check(
            ops.some((o) => o.kind === 0),
            "This work has no confirmed registration on this deployment",
          );
        const count = ops.filter((o) => o.kind === 1).length;
        if (action === "backfill") {
          check(
            work &&
              work.owner === me &&
              work.versions[count] &&
              b.v === count + 1,
          );
          res.json({
            result: "",
            operation: chain.stage(db, me, sender, sender, sender, {
              ...work,
              versions: work.versions.slice(0, count + 1),
            }),
          });
          return;
        }
        if (work)
          check(
            count === work.versions.length,
            "Publish existing versions from your Passport first",
          );
        if (action === "approve" || action === "reject")
          check(
            ops.some((o) => o.kind === 2 && o.reference === b.ticket),
            "The licensee needs to submit a signed Testnet request",
          );
      }
      const artist = s.artists.find((a) => a.id === me)!;
      const a = s.works.find((x) => x.id === b.id);
      if (action === "profile") Object.assign(artist, profile.parse(b));
      else if (action === "register" || action === "edit") {
        const data = meta.parse(b);
        check(
          !data.parent ||
            (!a &&
              s.works.some((x) => x.id === data.parent) &&
              data.relation) ||
            (a?.parent === data.parent && data.relation),
          "Choose a valid parent and relationship",
        );
        if (action === "edit") {
          check(a && a.owner === me);
          Object.assign(a, data);
          event("", a.id, "Metadata updated");
        } else {
          const bytes = Buffer.from(z.string().parse(b.bytes), "base64");
          check(
            bytes.length &&
              bytes.length <= 8388608 &&
              ["89504e47", "ffd8ff", "52494646"].some((x) =>
                bytes.subarray(0, 4).toString("hex").startsWith(x),
              ),
            "Use a PNG, JPEG or WebP up to 8 MB",
          );
          const image = sharp(bytes, { limitInputPixels: 32000000 });
          const { width, height, format } = await image.metadata();
          check(["jpeg", "png", "webp"].includes(format));
          const preview = await image
            .rotate()
            .resize({
              width: 1100,
              height: 1100,
              fit: "inside",
              withoutEnlargement: true,
            })
            .flatten()
            .jpeg()
            .toBuffer();
          const id = uid(),
            hash = digest(bytes);
          let storage = "Private local archive";
          if (enabled) {
            check(
              !read().works.some((w) => w.hash === hash),
              "Already registered",
            );
            check(
              Date.now() - lastWrite > 10000,
              "Wait ten seconds between network registrations",
            );
            lastWrite = Date.now();
            try {
              const uploader = createShelbyUploader(),
                blobName = "art/" + id;
              const blobData = Buffer.from(
                JSON.stringify({
                  id,
                  hash,
                  previewHash: digest(preview),
                  preview: preview.toString("base64"),
                }),
              );
              const root = await uploader.computeMerkleRoot(blobData);
              await uploader.upload({
                blobData,
                blobName,
                expirationMicros: (Date.now() + 86400000) * 1000,
              });
              storage +=
                " · Shelby preview manifest " +
                getShelbyContext().env.accountAddress +
                "/" +
                blobName +
                " · Merkle " +
                root;
            } catch {
              throw Error(
                "Shelby unavailable. Check credentials and funding. Registration stopped.",
              );
            }
          }
          s = read();
          check(
            !s.works.some((x) => x.hash === hash),
            "This file already has a registration",
          );
          check(
            !chain
              .journal(db)
              .some(
                (o) =>
                  o.account === me &&
                  o.art?.hash === hash &&
                  o.contract === chain.config.contract,
              ),
            "Already staged. Resume in Transactions.",
          );
          db.prepare("INSERT INTO images VALUES(?,?,?)").run(
            id,
            bytes,
            preview,
          );
          s.works.unshift({
            ...data,
            id,
            date: now(),
            owner: me,
            file:
              format +
              " · " +
              width +
              " × " +
              height +
              " · " +
              bytes.length +
              " bytes",
            hash,
            storage,
            versions: [],
            demo: false,
          });
          res.json({
            result: id,
            operation: chain.stage(
              db,
              me,
              sender,
              sender,
              sender,
              s.works[0]!,
              undefined,
              true,
            ),
          });
          return;
        }
      } else {
        check(a);
        const owner = a.owner === me;
        if (action === "publish") {
          check(owner && b.v === a.versions.length);
          const t = terms.parse(b);
          check(
            !t.rights.includes("Conditional") || t.conditions,
            "Explain the conditional permissions",
          );
          check(
            !t.price || t.mode === "Negotiated",
            "Use negotiated terms for pricing",
          );
          a.versions.push(publish(t));
          res.json({
            result: "",
            operation: chain.stage(db, me, sender, sender, sender, a),
          });
          return;
        } else {
          let g: Grant;
          if (action === "accept") {
            const t = a.versions.at(-1);
            check(
              !owner &&
                !a.demo &&
                t &&
                b.v === a.versions.length &&
                b.hash === t.hash,
              "Review the current license first",
            );
            const scope = z.array(z.string()).max(rules.length).parse(b.scope);
            check(scope.every((r) => t.rights[rules.indexOf(r)] === "Request"));
            check(
              !s.grants.some(
                (x) =>
                  x.art === a.id &&
                  x.user === me &&
                  x.v === b.v &&
                  (x.status === "Pending" ||
                    (active(x) &&
                      JSON.stringify(x.scope) === JSON.stringify(scope))),
              ),
              "You already have a pending request or an active license for this scope",
            );
            g = {
              id: uid(),
              art: a.id,
              user: me,
              v: b.v,
              status: "Pending",
              accepted: now(),
              issued: "",
              expires: "",
              scope,
              note: z.string().max(800).parse(b.note),
              hash: t.hash,
              title: a.title,
              issuer: s.artists.find((p) => p.id === a.owner)!.name,
            };
            s.grants.unshift(g);
          } else {
            check(owner && ["approve", "reject"].includes(action));
            const pending = s.grants.find(
              (x) =>
                x.art === a.id && x.id === b.ticket && x.status === "Pending",
            );
            check(pending);
            g = pending;
          }
          const t = a.versions[g.v - 1]!;
          if (action === "reject") g.status = "Rejected";
          else if (
            action === "approve" ||
            (t.mode === "Free" && !g.scope.length)
          ) {
            check(
              !s.grants.some(
                (x) =>
                  x.art === a.id &&
                  active(x) &&
                  (t.exclusive || a.versions[x.v - 1]!.exclusive),
              ),
              "Conflicting exclusive license",
            );
            g.status = "Issued";
            g.issued = now();
            if (t.days)
              g.expires = new Date(
                Date.now() + 86400000 * t.days,
              ).toISOString();
          }
          const creator = s.users.find((u) => u.id === a.owner)?.wallet;
          const recipient = s.users.find((u) => u.id === g.user)?.wallet;
          check(creator && recipient, "Both wallets must be linked");
          res.json({
            result: "",
            operation: chain.stage(db, me, sender, creator, recipient, a, g),
          });
          return;
        }
      }
    }
    save(s);
    res.json({ result });
  } catch (e) {
    res.status(400).json({
      error:
        e instanceof z.ZodError
          ? e.issues[0]?.path.join(".") + " · " + e.issues[0]?.message
          : e instanceof Error &&
              e.constructor === Error &&
              !e.message.includes("buffer")
            ? e.message
            : "Invalid image or request",
    });
  }
});
