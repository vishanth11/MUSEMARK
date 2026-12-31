import { useState, useEffect, type ReactNode, type FormEvent } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Proofs, useIdentity, type Chain } from "./Wallet";
import {
  active,
  choices,
  groups,
  modes,
  rules,
  summary,
  template,
  type Art,
  type Grant,
  type State,
  type Terms,
} from "./rights";
const api = "/api/studio",
  url = (id: string) => location.origin + "/#verify/" + id;
type Data = State & {
  chain: Chain;
  record?: Grant;
  timeline: { art: string; message: string }[];
};
const link = (path: string, title: ReactNode, cls = "") => (
  <a className={cls} href={"#" + path}>
    {title}
  </a>
);
const picture = (a: Art) => <img src={api + "/image/" + a.id} alt={a.title} />;
const opts = (items: readonly string[]) =>
  items.map((x) => <option key={x}>{x}</option>);
function field(
  name: string,
  label: string,
  value = "",
  required = false,
  type = "text",
) {
  return (
    <label>
      {label}
      <input
        {...{ type, name, required }}
        defaultValue={value}
        minLength={type === "password" ? 10 : undefined}
      />
    </label>
  );
}
function values(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget));
}
async function fingerprint(file: File) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
    ),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
}
export function App() {
  const [route, go] = useState(location.hash.slice(1)),
    [state, set] = useState<Data>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [message, notify] = useState("");
  const [page = "", id = ""] = route.split("/");
  async function refresh() {
    const r = await fetch(api + "?id=" + encodeURIComponent(id));
    if (!r.ok) throw Error("Registry unavailable");
    set(await r.json());
  }
  useEffect(() => {
    window.onhashchange = () => {
      go(location.hash.slice(1));
      fail("");
      window.scrollTo(0, 0);
    };
  }, []);
  useEffect(() => {
    let current = true;
    fetch(api + "?id=" + encodeURIComponent(id))
      .then((r) => r.json())
      .then((s) => {
        if (current) set(s);
      })
      .catch(() => fail("Registry unavailable. Check the API and reload."));
    return () => {
      current = false;
    };
  }, [route]);
  const [progress, report] = useState("");
  const identity = useIdentity(state?.chain, state?.me, refresh, fail, report);
  async function post(action: string, body: object, path = "", msg = "Saved") {
    wait(true);
    report("Preparing…");
    fail("");
    try {
      if (
        [
          "register",
          "anchor",
          "backfill",
          "publish",
          "approve",
          "reject",
          "accept",
        ].includes(action)
      )
        identity.guard();
      const r =
        action === "register"
          ? await new Promise<Response>((resolve, reject) => {
              const request = new XMLHttpRequest();
              request.open("POST", api + "/register");
              request.setRequestHeader("Content-Type", "application/json");
              request.setRequestHeader("X-Studio", "1");
              request.upload.onprogress = (e) => {
                if (e.lengthComputable)
                  report(
                    e.loaded === e.total
                      ? "Creating Passport…"
                      : "Uploading " +
                          Math.round((e.loaded * 100) / e.total) +
                          "%",
                  );
              };
              request.onload = () =>
                resolve(
                  new Response(request.responseText, {
                    status: request.status,
                  }),
                );
              request.onerror = () => reject(Error("Upload interrupted"));
              request.send(JSON.stringify(body));
            })
          : await fetch(api + "/" + action, {
              method: "POST",
              headers: { "Content-Type": "application/json", "X-Studio": "1" },
              body: JSON.stringify(body),
            });
      const data = await r.json();
      if (!r.ok) throw Error(data.error);
      if (data.operation) await identity.sign(data.operation);
      await refresh();
      location.hash = path + data.result;
      notify(data.operation ? "Confirmed on Aptos Testnet · " + msg : msg);
      setTimeout(() => notify(""), 3500);
    } catch (e) {
      void refresh().catch(() => {});
      fail(e instanceof Error ? e.message : "Could not save");
    } finally {
      wait(false);
    }
  }
  if (!state)
    return <main className="loading">{error || "Opening the gallery…"}</main>;
  const { works, artists, me, grants } = state;
  const artist = (key: string) => artists.find((x) => x.id === key);
  const by = (a: Art) => artist(a.owner)?.name;
  const mine = works.filter((a) => a.owner === me);
  const account = artist(me);
  const art = works.find((x) => x.id === id);
  function gallery(list: Art[], filter = true) {
    return <Gallery {...{ list, filter, by, me }} />;
  }
  function passport(a: Art) {
    const anchored = state?.chain.registered.includes(a.id);
    const missing = a.versions.findIndex(
      (v, i) => !state?.chain.published.includes(a.id + "/" + (i + 1)),
    );
    const t = a.versions.at(-1),
      owner = a.owner === me;
    return (
      <>
        <section className="split">
          <div>
            {picture(a)}
            <p>
              {a.category} / {a.tags} · Created {a.created}
            </p>
          </div>
          <div>
            <small>
              {a.demo
                ? "Demo artwork"
                : state?.chain.registered.includes(a.id)
                  ? "Artwork Passport · Aptos"
                  : "Legacy local record"}{" "}
              / {a.date.slice(0, 10)}
            </small>
            <h2>{a.title}</h2>
            {link("artist/" + a.owner, by(a), "blue")}
            <p>{a.description}</p>
            <h3>AI use & disclosure</h3>Creator declaration · {a.disclosure}{" "}
            {a.details}
            <p>
              {t
                ? "License v" + a.versions.length + " · " + t.mode
                : "No license offered"}
            </p>
            <div className="row">
              {owner && (
                <>
                  {!anchored ? (
                    <button
                      className="btn"
                      onClick={() => post("anchor", { id: a.id }, route)}
                    >
                      Register on Testnet ↗
                    </button>
                  ) : missing >= 0 ? (
                    <button
                      className="btn"
                      onClick={() =>
                        post("backfill", { id: a.id, v: missing + 1 }, route)
                      }
                    >
                      Sign existing terms v{missing + 1} ↗
                    </button>
                  ) : (
                    link("license/" + a.id, "License Studio", "btn")
                  )}
                  {link("edit/" + a.id, "Edit details", "outline")}
                </>
              )}
              {link("verify/" + a.id, "Verify record ↗", "outline")}
              <button
                onClick={() =>
                  navigator.clipboard.writeText(url(a.id)).then(
                    () => notify("Verification link copied"),
                    () => fail(url(a.id)),
                  )
                }
              >
                Copy link
              </button>
            </div>
          </div>
        </section>
        {!a.demo && <Proofs lookup={a.id} />}
        {t && (
          <section>
            <h2>What can I do with this work?</h2>
            <Matrix t={t} />
            <p>{summary(t)}</p>
            {a.demo
              ? "Demo only · No licenses issued"
              : !anchored || missing >= 0
                ? "Licensing opens once registration and terms are confirmed on Aptos."
                : !owner &&
                  (me ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const f = new FormData(e.currentTarget);
                        post(
                          "accept",
                          {
                            id: a.id,
                            v: a.versions.length,
                            hash: t.hash,
                            scope: f.getAll("scope"),
                            note: f.get("note"),
                          },
                          "wallet",
                          "See your status in Rights Wallet",
                        );
                      }}
                    >
                      {rules.map(
                        (r, i) =>
                          t.rights[i] === "Request" && (
                            <label key={r}>
                              <input type="checkbox" name="scope" value={r} />{" "}
                              Request {r}
                            </label>
                          ),
                      )}
                      {field("note", "Proposed use for creator review")}
                      <label>
                        <input required type="checkbox" /> I accept version{" "}
                        {a.versions.length} above. Requested uses require
                        approval. No payments are processed.
                      </label>
                      <button className="btn">
                        {t.mode === "Free"
                          ? "Get license or submit selected requests"
                          : "Request approval"}
                      </button>
                    </form>
                  ) : (
                    link("login/" + route, "Sign in to license", "btn")
                  ))}
            {a.versions.map((v, i) => (
              <details key={i}>
                <summary>
                  Version {i + 1} · {v.date}
                </summary>
                {summary(v)}
                <p>{v.hash}</p>
              </details>
            ))}
          </section>
        )}
        <section className="split">
          <div>
            <h2>Digital integrity</h2>
            <Evidence a={a} />
            <QRCodeSVG value={url(a.id)} />
          </div>
          <div>
            <h2>Provenance</h2>
            {state?.timeline
              .filter((x) => x.art === a.id)
              .reverse()
              .map((x, i) => (
                <p key={i}>{x.message}</p>
              ))}
            <h3>Creative Lineage · creator-declared</h3>
            {!a.parent &&
              !works.some((w) => w.parent === a.id) &&
              "No relationships declared."}
            {works
              .filter((w) => w.id === a.parent || w.parent === a.id)
              .map((w) => (
                <p key={w.id}>
                  {w.id === a.parent
                    ? "Parent · " + a.relation
                    : "Edition · " + w.relation}{" "}
                  → {link("art/" + w.id, w.title + " by " + by(w), "blue")}
                </p>
              ))}
          </div>
        </section>
      </>
    );
  }
  function tickets(list: Grant[]) {
    return list.length ? (
      list.map((g) => {
        const a = works.find((w) => w.id === g.art)!,
          t = a.versions[g.v - 1]!,
          owner = a.owner === me;
        return (
          <article key={g.id} className="receipt">
            <div>{link("art/" + a.id, picture(a))}</div>
            <div>
              <small>
                {g.status === "Issued" && !active(g) ? "Expired" : g.status} · v
                {g.v}
              </small>
              <h3>
                {g.title} / {g.issuer}
              </h3>
              Licensee · {artist(g.user)?.name} ({g.user})
              <p>
                Accepted {g.accepted} · {g.note}
              </p>
              <p>Requested uses · {g.scope.join(", ") || "Standard terms"}</p>
              {summary(t, g.status === "Issued" ? g.scope : [])}
              {owner && g.status === "Pending" && (
                <div className="row">
                  {["approve", "reject"].map((action) => (
                    <button
                      className="btn"
                      key={action}
                      onClick={() =>
                        confirm(
                          action + " this request including selected uses?",
                        ) && post(action, { id: a.id, ticket: g.id }, route)
                      }
                    >
                      {action}
                    </button>
                  ))}
                </div>
              )}
              {g.issued && (
                <>
                  <p>
                    Issued {g.issued} · Expires {g.expires || "never"}
                  </p>
                  {link("verify/" + g.id, "Verify receipt " + g.id, "blue")}
                  <Proofs lookup={g.id} />
                  <p>Terms SHA-256 · {g.hash}</p>
                  <button onClick={() => window.print()}>Print records</button>
                  {!owner && <Checker {...{ t, g }} />}
                </>
              )}
            </div>
          </article>
        );
      })
    ) : (
      <p>No records yet.</p>
    );
  }
  function content(): ReactNode {
    if (!state) return;
    if (!page)
      return (
        <>
          <Hero works={works.filter((a) => a.demo)} by={by} />
          <section>
            <div className="between">
              <h2>Selected works</h2>
              {link("explore", "Explore all ↗", "blue")}
            </div>
            {gallery(works.slice(0, 6), false)}
          </section>
          <Guide />
        </>
      );
    if (page === "guide") return <Guide />;
    if (page === "explore")
      return (
        <>
          <h1>Explore artworks</h1>
          {gallery(works)}
        </>
      );
    if (page === "artists")
      return (
        <>
          <h1>Artists</h1>
          {artists
            .filter((p) => works.some((w) => w.owner === p.id))
            .map((p) => (
              <article key={p.id}>
                {link(
                  "artist/" + p.id,
                  <div className="between">
                    <h2>{p.name}</h2>
                    {works.filter((a) => a.owner === p.id).length} works ↗
                  </div>,
                )}
              </article>
            ))}
        </>
      );
    if (page === "artist") {
      const p = artist(id);
      return (
        p && (
          <>
            <h1>{p.name}</h1>
            <p>{p.bio}</p>
            <a className="blue" href={p.url}>
              {p.url}
            </a>
            {gallery(works.filter((a) => a.owner === id))}
          </>
        )
      );
    }
    if (page === "verify") return <Verify {...{ id, state }} />;
    if (page === "art") return art ? passport(art) : "Record missing";
    if (!account || page === "profile") {
      const join = page === "join",
        profile = !!account,
        next =
          route.split("/").slice(1).join("/") ||
          (!["join", "login"].includes(page) ? route : "studio");
      return (
        <form
          className="narrow"
          onSubmit={(e) =>
            post(
              profile ? "profile" : join ? "join" : "login",
              { bio: "", url: "", ...values(e) },
              profile ? "studio" : next,
              profile ? "Profile updated" : "Welcome",
            )
          }
        >
          <h2>
            {profile ? "Public profile" : join ? "Create account" : "Sign in"}
          </h2>
          {(profile || join) &&
            field(
              "name",
              "Public artist or licensee name",
              account?.name,
              true,
            )}
          {profile ? (
            <>
              {field("bio", "Biography", account.bio)}
              {field("url", "Portfolio", account.url, false, "url")}
            </>
          ) : (
            <>
              {field("email", "Private email", "", true, "email")}
              {field(
                "password",
                "Password · 10 or more characters",
                "",
                true,
                "password",
              )}
            </>
          )}
          <button className="btn">
            {profile ? "Save" : join ? "Join LICENSEIT" : "Sign in"}
          </button>
          {profile ? (
            <button
              type="button"
              onClick={() => post("logout", {}, "", "Signed out")}
            >
              Sign out
            </button>
          ) : (
            link(
              (join ? "login/" : "join/") + next,
              join ? "Sign in instead" : "Create account",
              "blue",
            )
          )}
        </form>
      );
    }
    if (page === "register" || (page === "edit" && art?.owner === me))
      return (
        <Upload
          {...{ works, post, fail }}
          art={page === "edit" ? art : undefined}
          shelby={state.shelby}
        />
      );
    if (page === "license" && art?.owner === me)
      return <Editor a={art} post={post} />;
    if (page === "transactions") return identity.transactions();
    if (page === "wallet")
      return (
        <>
          <h1>Rights Wallet</h1>
          {identity.panel(true)}
          {tickets(grants.filter((g) => g.user === me))}
        </>
      );
    const issued = grants.filter((g) => g.user !== me);
    return (
      <>
        <small>Creator Studio / {account.name}</small>
        {identity.panel(true)}
        <h1>
          {mine.length} works · {issued.filter(active).length} active licenses
        </h1>
        <div className="row">
          {link("studio", "My artworks", "outline")}
          {link(
            "requests",
            issued.filter((g) => g.status === "Pending").length +
              " pending · All licenses",
            "outline",
          )}
          {link("activity", "Activity", "outline")}
          {link("profile", "Profile", "outline")}
        </div>
        {page === "activity" ? (
          state.events.length ? (
            state.events.map((x, i) => <article key={i}>{x}</article>)
          ) : (
            <p>No activity yet.</p>
          )
        ) : page === "requests" ? (
          tickets(issued)
        ) : (
          gallery(mine)
        )}
      </>
    );
  }
  return (
    <>
      <header>
        <nav>
          {link(
            "",
            <>
              <i />
              LICENSEIT
            </>,
            "logo",
          )}
          <div className="row">
            {link("explore", "Explore")}
            {link("artists", "Artists")}
            {link("guide", "How it works")}
            {link("verify", "Verify")}
          </div>
          <div className="row">
            {me ? (
              <>
                {link("studio", "Studio")}
                {link("wallet", "Wallet")}
                {link("profile", "Account")}
              </>
            ) : (
              link("login", "Sign in")
            )}
            {identity.button()}
            {link("register", "Register artwork ↗", "btn")}
          </div>
        </nav>
      </header>
      {identity.dialog()}
      {(busy || error || message) && (
        <button
          role="status"
          className="toast"
          onClick={() => {
            fail("");
            notify("");
          }}
        >
          {busy ? progress || "Saving…" : error || message}
        </button>
      )}
      <main inert={busy} key={route}>
        {me &&
          ["profile", "register", "license", "art"].includes(page) &&
          identity.panel()}
        {content()}
      </main>
      <footer>
        <nav>
          LICENSEIT © · Your art. Your rights. Your rules.
          {link("guide", "Guide & terms")}
          {link("verify", "Verify")}
          {link("register", "Register artwork ↗")}
        </nav>
      </footer>
    </>
  );
}
type Post = (
  action: string,
  body: object,
  path: string,
  msg?: string,
) => unknown;
type Collection = { list: Art[]; by: (a: Art) => string | undefined };
function Hero({ works, by }: { works: Art[]; by: Collection["by"] }) {
  const [i, slide] = useState(0),
    a = works[i]!;
  return (
    <section className="hero">
      <div>
        <small>
          <b>✳</b> Creative rights platform
        </small>
        <h1>
          Your creativity
          <br />
          deserves
          <br />
          <em>clear rights.</em>
        </h1>
        <p>
          Register your artwork, set licensing terms, and give anyone a simple
          way to verify permissions.
        </p>
        <div className="row">
          {link("register", "Register your artwork ↗", "btn")}
          {link("explore", "Explore artworks →", "outline")}
        </div>
      </div>
      <div className="feature">
        {link("art/" + a.id, picture(a))}
        <div className="between">
          <div>
            <strong>{a.title}</strong> · {by(a)}
            <small>
              Demo collection / 0{i + 1} of 0{works.length}
            </small>
          </div>
          <div className="row">
            {[-1, 1].map((n) => (
              <button
                aria-label={n < 0 ? "Previous" : "Next"}
                key={n}
                onClick={() => slide((i + n + works.length) % works.length)}
              >
                {n < 0 ? "←" : "→"}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
function Gallery({
  list,
  by,
  me,
  filter,
}: Collection & { me: string; filter: boolean }) {
  const [q, Q] = useState(""),
    [category, C] = useState(""),
    [mode, M] = useState(""),
    [rule, R] = useState(""),
    [choice, F] = useState("Allowed"),
    [sort, S] = useState("");
  const show = list.filter((a) => {
    const t = a.versions.at(-1);
    return (
      (!category || category === a.category) &&
      (!mode || mode === (t?.mode || "Closed")) &&
      (!rule || t?.rights[rules.indexOf(rule)] === choice) &&
      [a.title, by(a), a.tags, a.category]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase())
    );
  });
  if (sort === "Title") show.sort((a, b) => a.title.localeCompare(b.title));
  return (
    <>
      {filter && (
        <div className="filters">
          <input
            placeholder="Search works or artists"
            onChange={(e) => Q(e.target.value)}
          />
          <select onChange={(e) => C(e.target.value)}>
            <option value="">All categories</option>
            {opts([...new Set(list.map((a) => a.category))])}
          </select>
          <select onChange={(e) => M(e.target.value)}>
            <option value="">All licenses</option>
            {opts([...modes, "Closed"])}
          </select>
          <select onChange={(e) => R(e.target.value)}>
            <option value="">Any permission</option>
            {opts(rules)}
          </select>
          {rule && (
            <select onChange={(e) => F(e.target.value)}>{opts(choices)}</select>
          )}
          <select onChange={(e) => S(e.target.value)}>
            {opts(["Recent", "Title"])}
          </select>
        </div>
      )}
      <div className="grid">
        {show.map((a) => (
          <div key={a.id}>
            {link(
              "art/" + a.id,
              <>
                <div className="frame">{picture(a)}</div>
                <div className="between">
                  <strong>{a.title}</strong>
                  <span>{a.versions.at(-1)?.mode || "Closed"}</span>
                </div>
                {by(a)} · {a.category} {a.demo ? " / Demo" : ""}
              </>,
            )}
            {a.owner === me && (
              <p>
                {a.date.slice(0, 10)} ·{" "}
                {link("license/" + a.id, "License Studio ↗", "blue")}
              </p>
            )}
          </div>
        ))}
      </div>
      {!show.length && (
        <p>No works here yet. {link("register", "Register artwork", "blue")}</p>
      )}
    </>
  );
}
function Guide() {
  return (
    <section>
      <small>How it works</small>
      <h2>Sharing art leaves questions.</h2>
      <p>
        Can I print it? Sell it? Train a model on it? Each artist sets separate
        rules for personal and commercial use, copies, edits, distribution,
        exhibition and AI.
      </p>
      {[
        "Register a work and declare how you made it.",
        "Record the original file’s SHA-256 fingerprint.",
        "Publish permissions and review requests.",
        "Share a Passport and verify the accepted version.",
      ].map((x, i) => (
        <article key={x}>
          0{i + 1}　 {x}
        </article>
      ))}
      <h3>Terms & privacy</h3>
      <p>
        Submit only work you have authority to license. Profiles, previews,
        metadata and terms are public. Receipt links disclose granted
        permissions. Originals stay in local storage. Fingerprints establish
        byte matches only. Authorship and copyright eligibility remain
        unverified. Review custom terms independently.
      </p>
      {link("register", "Register your artwork ↗", "btn")}
    </section>
  );
}
function Upload({
  works,
  post,
  fail,
  art,
  shelby,
}: {
  works: Art[];
  post: Post;
  fail: (e: string) => void;
  art?: Art;
  shelby: boolean;
}) {
  const [src, set] = useState(""),
    [info, I] = useState(""),
    [progress, P] = useState(0);
  function read(f?: File) {
    if (!f) return;
    set("");
    I("");
    if (
      f.size > 8388608 ||
      !["image/png", "image/jpeg", "image/webp"].includes(f.type)
    )
      return fail("Choose PNG, JPEG or WebP up to 8 MB");
    const reader = new FileReader();
    reader.onprogress = (e) => P(e.loaded / e.total);
    reader.onload = () => {
      set(String(reader.result));
      I(f.name + " · " + f.size + " bytes");
      P(1);
      fail("");
    };
    reader.onerror = () => fail("Unable to read image");
    reader.readAsDataURL(f);
  }
  return (
    <form
      className="split"
      onSubmit={(e) => {
        const data = values(e);
        if (confirm("Publish this preview and metadata publicly?"))
          post(
            art ? "edit" : "register",
            { ...data, id: art?.id, bytes: src.split(",")[1] },
            art ? "art/" + art.id : "art/",
            art
              ? "Metadata saved"
              : "Registered · Open License Studio to offer terms",
          );
      }}
    >
      <div>
        <small>01 / Original</small>
        <h2>{art ? "Edit artwork" : "Register artwork"}</h2>
        {art ? (
          picture(art)
        ) : (
          <label
            className="drop"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              read(e.dataTransfer.files[0]);
            }}
          >
            {src && <img src={src} alt="Preview" />}Drop an image or choose a
            file · 8 MB
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => read(e.target.files?.[0])}
            />
            {info}
            <progress value={progress} />
          </label>
        )}
      </div>
      <div>
        <small>02 / Artwork details</small>
        {field("title", "Title", art?.title, true)}
        {field("description", "Description", art?.description)}
        {field("category", "Category", art?.category, true)}
        {field("tags", "Tags", art?.tags)}
        {field("created", "Creation date", art?.created, true, "date")}
        <small>03 / Creator declaration</small>
        <label>
          Process
          <select name="disclosure" defaultValue={art?.disclosure}>
            {opts([
              "Human-created",
              "AI-assisted",
              "AI-generated",
              "Collaborative / mixed",
            ])}
          </select>
        </label>
        {field("details", "Process details", art?.details)}
        <label>
          Creative Lineage
          <select name="parent" defaultValue={art?.parent}>
            {!art?.parent && <option value="">Original</option>}
            {works
              .filter((w) => !art || art.parent === w.id)
              .map((w) => (
                <option key={w.id} value={w.id}>
                  {w.title} / {w.id}
                </option>
              ))}
          </select>
        </label>
        {field("relation", "Relationship and license reference", art?.relation)}
        <small>04 / Integrity</small>
        <p>
          Private local original · SHA-256 ·{" "}
          {shelby
            ? "Shelby publishes the preview before wallet confirmation, even if you later cancel"
            : "Shelby disabled"}
          . Your profile name and preview will be public.
        </p>
        <button disabled={!art && !src} className="btn">
          {art ? "Update Passport" : "Register & open Passport"}
        </button>
      </div>
    </form>
  );
}
function Matrix({ t, edit }: { t: Terms; edit?: (next: Terms) => void }) {
  return (
    <div className={edit ? "" : "matrix"}>
      {Object.entries(groups).map(([group, items]) => (
        <div key={group}>
          <h3>{group}</h3>
          {items.map((r) => {
            const i = rules.indexOf(r);
            return (
              <label className="between" key={r}>
                {r}
                {edit ? (
                  <select
                    value={t.rights[i]}
                    onChange={(e) => {
                      const rights = t.rights.slice();
                      rights[i] = choices[e.target.selectedIndex]!;
                      edit({ ...t, rights });
                    }}
                  >
                    {opts(choices)}
                  </select>
                ) : (
                  <span className={t.rights[i]}>{t.rights[i]}</span>
                )}
              </label>
            );
          })}
        </div>
      ))}
    </div>
  );
}
function Editor({ a, post }: { a: Art; post: Post }) {
  const [t, set] = useState<Terms>(a.versions.at(-1) || template(["Personal"]));
  const presets = [
    ["Personal"],
    ["Educational", "Digital copies"],
    ["Editorial", "Online publication"],
    ["Commercial", "Website", "Digital copies", "Promotion"],
    ["Printing", "Exhibition"],
    ["Personal", "Social media"],
    ["Personal", "Website", "Editorial"],
    rules.slice(0, -6),
    [],
  ];
  return (
    <>
      <small>License Studio / {a.title}</small>
      <h2>Define permissions</h2>
      <div className="split">
        <div>
          <label>
            Start from a template
            <select
              value=""
              onChange={(e) =>
                set(template(presets[e.target.selectedIndex - 1]!))
              }
            >
              <option disabled value="">
                Choose template
              </option>
              {opts([
                "Personal",
                "Education",
                "Editorial",
                "Commercial digital",
                "Print & exhibition",
                "Attribution",
                "No derivatives",
                "No AI training",
                "Custom",
              ])}
            </select>
          </label>
          <Matrix t={t} edit={set} />
        </div>
        <div className="sticky">
          <small>Live preview / version {a.versions.length + 1}</small>
          <p>{summary(t)}</p>
          <label>
            Availability
            <select
              value={t.mode}
              onChange={(e) =>
                set({ ...t, mode: modes[e.target.selectedIndex]! })
              }
            >
              {opts(modes)}
            </select>
          </label>
          {(
            ["credit", "territory", "limits", "conditions", "price"] as const
          ).map((k, i) => (
            <label key={k}>
              {
                [
                  "Required credit (blank for none)",
                  "Territory",
                  "Usage limits",
                  "Conditions & restrictions",
                  "Negotiated price note · Payments unavailable",
                ][i]
              }
              <input
                value={t[k]}
                onChange={(e) => set({ ...t, [k]: e.target.value })}
              />
            </label>
          ))}
          <label>
            Duration in days · 0 for perpetual
            <input
              type="number"
              min="0"
              value={t.days}
              onChange={(e) => set({ ...t, days: Number(e.target.value) })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={t.exclusive}
              onChange={(e) => set({ ...t, exclusive: e.target.checked })}
            />{" "}
            Exclusive
          </label>
          <button
            className="btn"
            onClick={() =>
              confirm("Publish these terms as a permanent version?") &&
              post(
                "publish",
                { ...t, id: a.id, v: a.versions.length },
                "art/" + a.id,
              )
            }
          >
            Publish license ↗
          </button>
        </div>
      </div>
    </>
  );
}
function Evidence({ a }: { a: Art }) {
  const [status, update] = useState(
    a.storage.includes("Shelby")
      ? "Shelby commitment unchecked"
      : "No Shelby proof",
  );
  return (
    <>
      <p>
        {a.demo ? "Sample only" : "Platform registration found"} · {a.id}
      </p>
      <p>{a.file}</p>
      <p>SHA-256 · {a.hash}</p>
      <p>{a.storage}</p>
      <p>{status}. Registration does not prove authorship.</p>
      {a.storage.includes("Shelby") && (
        <button
          onClick={async () => {
            update("Checking Shelby…");
            try {
              const response = await fetch(api + "/chain/" + a.id);
              update((await response.json()).status);
            } catch {
              update("Chain lookup unavailable");
            }
          }}
        >
          Check blockchain record
        </button>
      )}
    </>
  );
}
function Verify({ state, id }: { state: Data; id: string }) {
  const [hash, H] = useState("");
  const g = state.record?.id === id ? state.record : undefined,
    a = state.works.find(
      (w) =>
        w.id === (g?.art || state.chain.lookup || id) ||
        (!id && w.hash === hash),
    );
  return (
    <div className="narrow">
      <small>Trust center</small>
      <h2>Blockchain verification</h2>
      <form
        onSubmit={(e) =>
          (location.hash =
            "verify/" + String(values(e).key).trim().split("/").pop())
        }
      >
        {field(
          "key",
          "Artwork ID, receipt ID, transaction hash or Passport URL",
          id,
          true,
        )}
        <button className="btn">Check record</button>
      </form>
      <label>
        Compare original locally
        <input
          type="file"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (file) H(await fingerprint(file));
          }}
        />
      </label>
      {a ? (
        <>
          <h3>{link("art/" + a.id, a.title + " ↗", "blue")}</h3>
          <strong>
            {hash
              ? hash === a.hash
                ? "Exact file match"
                : "File mismatch"
              : "File not compared"}
          </strong>
          <Evidence a={a} />
          <Proofs lookup={id || a.id} />
          {g && (
            <>
              <h3>
                {active(g) ? "Active" : "Expired"} license · v{g.v}
              </h3>
              <p>
                {g.issued} → {g.expires || "Perpetual"}
              </p>
              {a.versions[g.v - 1]?.hash === g.hash
                ? "Recorded terms hash matches"
                : "Terms mismatch"}
              <p>{summary(a.versions[g.v - 1]!, g.scope)}</p>
            </>
          )}
        </>
      ) : /^0x[0-9a-f]{64}$/i.test(id) ? (
        state.chain.contract ? (
          <Proofs lookup={id} />
        ) : (
          <p>Set the Testnet package address to look up transactions.</p>
        )
      ) : id || hash ? (
        "No matching public record."
      ) : (
        "Choose a file to search by SHA-256."
      )}
    </div>
  );
}
function Checker({ g, t }: { g: Grant; t: Terms }) {
  const cases: Record<string, string[]> = {
    Advertisement: ["Commercial", "Promotion"],
    "Print on merchandise": ["Commercial", "Printing", "Merchandise"],
    "Display on website": ["Website"],
    Modify: ["Editing"],
    "AI training dataset": ["Training datasets", "AI training"],
  };
  const [purpose, set] = useState("Advertisement");
  const result = (cases[purpose] || [purpose]).map((r) => ({
    r,
    c: g.scope.includes(r) ? "Allowed" : t.rights[rules.indexOf(r)]!,
  }));
  const status = Math.max(
    ...result.map((x) => choices.indexOf(x.c)),
    t.credit || t.conditions || t.limits || t.territory !== "Worldwide" ? 1 : 0,
  );
  return (
    <>
      <h3>Can I use this?</h3>
      <select onChange={(e) => set(e.target.value)}>
        {opts([...Object.keys(cases), ...rules])}
      </select>
      <p>
        {active(g)
          ? [
              "Permitted",
              "Conditional",
              "Additional creator permission required",
              "Not permitted",
            ][status]
          : "Expired"}{" "}
        · {result.map((x) => x.r + " — " + x.c).join(", ")}
      </p>
      All conditions above apply. Decision support only.
    </>
  );
}
