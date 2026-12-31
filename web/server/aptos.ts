import {
  Aptos,
  AptosConfig,
  AccountAddress,
  Ed25519PublicKey,
  Ed25519Signature,
  AnyPublicKey,
} from "@aptos-labs/ts-sdk";
import {
  EIP1193DerivedPublicKey,
  EIP1193PersonalSignature,
  defaultEthereumAuthenticationFunction,
} from "@aptos-labs/derived-wallet-ethereum";
import { aptosNetwork as network } from "../src/aptosNetwork.js";
import { randomUUID, createHash } from "node:crypto";
import {
  meta,
  terms,
  type Art,
  type Grant,
  type Version,
  type State,
} from "../src/rights.js";
import type { DatabaseSync } from "node:sqlite";
import { readFileSync, existsSync } from "node:fs";
import { parseEnv } from "node:util";

export const address = (s: string) =>
  AccountAddress.fromString(s).toStringLong();
const sdk = new Aptos(new AptosConfig({ network }));
const envFile = new URL("../../.env", import.meta.url);
const configured =
  process.env.MUSEMARK_TESTNET_MODULE ??
  (existsSync(envFile)
    ? parseEnv(readFileSync(envFile, "utf8")).MUSEMARK_TESTNET_MODULE
    : "");
const contract =
  configured && /^0x[a-f0-9]{64}$/i.test(configured) ? address(configured) : "";
export const config = { network, chainId: 2, contract };
const moduleId = contract + "::rights";
export function ensure(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}
const digest = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
const challenges = new Map<
  string,
  {
    message: string;
    nonce: string;
    end: number;
    wallet: string;
    origin: string;
  }
>();
export function challenge(
  token: string,
  user: string,
  wallet: string,
  origin: string,
) {
  const nonce = randomUUID(),
    end = Date.now() + 180000;
  const message =
    "Link Aptos Testnet wallet " +
    address(wallet) +
    " to MUSEMARK account " +
    user +
    " at " +
    origin +
    " until " +
    new Date(end).toISOString();
  challenges.set(token, {
    message,
    nonce,
    end,
    wallet: address(wallet),
    origin,
  });
  return { message, nonce };
}
export function consume(
  token: string,
  signature: string,
  publicKey: string,
  ethereumAddress?: string,
) {
  const c = challenges.get(token);
  challenges.delete(token);
  ensure(c && c.end > Date.now(), "Challenge expired or already used");
  const message = new TextEncoder().encode(
    "APTOS\nmessage: " + c.message + "\nnonce: " + c.nonce,
  );
  if (ethereumAddress !== undefined) {
    ensure(
      typeof ethereumAddress === "string" &&
        /^0x[0-9a-fA-F]{40}$/.test(ethereumAddress),
      "Invalid Ethereum identity",
    );
    // Match the official wallet's window.location.host (including port).
    const key = new EIP1193DerivedPublicKey({
      domain: new URL(c.origin).host,
      ethereumAddress: ethereumAddress as `0x${string}`,
      authenticationFunction: defaultEthereumAuthenticationFunction,
    });
    ensure(
      key.authKey().derivedAddress().toStringLong() === c.wallet,
      "Derived Aptos address mismatch",
    );
    ensure(
      key.verifySignature({
        message,
        signature: new EIP1193PersonalSignature(signature),
      }),
      "Invalid Ethereum signature",
    );
    return { wallet: c.wallet, keys: null };
  }
  const key = new Ed25519PublicKey(publicKey);
  ensure(
    key.verifySignature({
      message,
      signature: new Ed25519Signature(signature),
    }),
    "Invalid signature",
  );
  return {
    wallet: c.wallet,
    keys: [key, new AnyPublicKey(key)].map((k) =>
      k.authKey().derivedAddress().toStringLong(),
    ),
  };
}
export async function authenticate(
  token: string,
  signature: string,
  publicKey: string,
  ethereumAddress?: string,
) {
  const { wallet, keys } = consume(
    token,
    signature,
    publicKey,
    ethereumAddress,
  );
  // A derivable account need not exist on-chain before the first funded transfer.
  if (!keys) return wallet;
  const info = await sdk
    .getAccountInfo({ accountAddress: wallet })
    .catch(() => {
      throw Error(
        "Cannot verify account. Fund this wallet on Aptos Testnet and retry.",
      );
    });
  ensure(
    keys.includes(address(info.authentication_key)),
    "Wallet key does not match this account",
  );
  return wallet;
}
export async function ready() {
  ensure(
    contract,
    "Testnet rights module is not configured. Set MUSEMARK_TESTNET_MODULE.",
  );
  try {
    ensure((await sdk.getLedgerInfo()).chain_id === 2, "Wrong chain");
    const m = await sdk.getAccountModule({
      accountAddress: contract,
      moduleName: "rights",
    });
    ensure(
      m.abi?.exposed_functions.some((f) => f.name === "record" && f.is_entry),
      "Missing module",
    );
  } catch {
    throw Error("Aptos Testnet or the deployed rights module is unavailable");
  }
}
type Snapshot = {
  art?: Art;
  terms?: Version;
  grant?: Grant;
  submitted?: string;
  lastHash?: string;
};
type Intent = Snapshot & {
  id: string;
  account: string;
  sender: string;
  contract: string;
  kind: number;
  creator: string;
  recipient: string;
  work: string;
  reference: string;
  version: number;
  hash: string;
  date: string;
  status: string;
  args: (string | boolean | number)[];
};
export function stage(
  db: DatabaseSync,
  account: string,
  sender: string,
  creator: string,
  recipient: string,
  a: Art,
  g?: Grant,
  register = false,
) {
  const kind = register
    ? 0
    : !g
      ? 1
      : g.status === "Pending"
        ? 2
        : g.status === "Rejected"
          ? 5
          : g.user === account
            ? 3
            : 4;
  const version = register ? 0 : (g?.v ?? a.versions.length);
  const t = a.versions[version - 1];
  const reference = register
    ? digest([meta.parse(a), a.storage])
    : (g?.id ?? a.id);
  const args = [
    kind,
    creator,
    a.id,
    String(version),
    t?.hash ?? a.hash,
    reference,
    recipient,
    g?.scope.length ? digest(g.scope) : "",
    t?.mode === "Free",
    t?.exclusive ?? false,
    String(t?.days ?? 0),
  ];
  const op: Intent = {
    id: randomUUID(),
    account,
    sender,
    contract,
    kind,
    creator,
    recipient,
    work: a.id,
    reference,
    version,
    hash: "",
    date: new Date().toISOString(),
    status: "Awaiting signature",
    args,
    art: register ? a : undefined,
    terms: kind === 1 ? t : undefined,
    grant: g,
  };
  const previous = journal(db).find(
    (x) =>
      x.contract === contract &&
      x.account === account &&
      x.work === a.id &&
      x.kind === kind &&
      x.version === version &&
      x.status !== "Confirmed" &&
      (kind < 2 ||
        (kind >= 4 && x.reference === reference) ||
        (kind < 4 && digest(x.grant?.scope) === digest(g?.scope))),
  );
  if (
    previous &&
    digest(previous.args.filter((_, i) => i !== 5)) ===
      digest(args.filter((_, i) => i !== 5))
  ) {
    ensure(!previous.hash, "Already submitted. Recheck in Transactions.");
    return transaction(previous);
  }
  persist(db, op);
  return transaction(op);
}
const transaction = (op: Intent) => ({
  id: op.id,
  sender: op.sender,
  data: {
    function: op.contract + "::rights::record",
    functionArguments: op.args,
  },
});
function persist(db: DatabaseSync, op: Intent) {
  db.prepare("INSERT OR REPLACE INTO operations VALUES(?,?)").run(
    op.id,
    JSON.stringify(op),
  );
}
export function journal(db: DatabaseSync): Intent[] {
  return db
    .prepare("SELECT data FROM operations ORDER BY rowid DESC")
    .all()
    .map((row) => JSON.parse(String(row.data)));
}
export function history(db: DatabaseSync, user: string) {
  return journal(db)
    .filter((o) => o.account === user)
    .map(
      ({
        id,
        kind,
        work,
        reference,
        version,
        hash,
        date,
        status,
        sender,
        submitted,
        lastHash,
      }) => ({
        id,
        kind,
        work,
        reference,
        version,
        hash,
        date,
        status,
        sender,
        submitted,
        lastHash,
      }),
    );
}
export function cancelled(
  db: DatabaseSync,
  user: string,
  id: string,
  rejected: boolean,
) {
  const op = journal(db).find((o) => o.account === user && o.id === id);
  if (op && !op.hash) {
    op.status = rejected ? "Rejected by user" : "Signing failed";
    persist(db, op);
  }
}
export function matchEvent(
  op: Intent,
  sender: string,
  data: Record<string, unknown>,
) {
  const fields = [
    "kind",
    "creator",
    "art",
    "version",
    "digest",
    "reference",
    "recipient",
    "scope",
    "instant",
    "exclusive",
    "days",
  ];
  ensure(
    address(sender) === op.sender &&
      fields.every(
        (k, i) =>
          String(op.args[i]) ===
          ([1, 6].includes(i) ? address(String(data[k])) : String(data[k])),
      ),
    "Signer or event fields do not match the staged operation",
  );
}
async function inspect(op: Intent) {
  ensure(op.contract === contract && contract, "Different deployment");
  const tx = await sdk.getTransactionByHash({ transactionHash: op.hash });
  ensure(tx.type === "user_transaction", "Awaiting transaction confirmation");
  ensure(tx.success, "Transaction aborted on Testnet");
  const event = tx.events.find((e) => e.type === moduleId + "::Recorded");
  ensure(event, "Expected rights event missing");
  matchEvent(op, tx.sender, event.data);
  return new Date(Number(event.data.at) * 1000).toISOString();
}
export async function proof(
  db: DatabaseSync,
  s: State | Pick<State, "works" | "grants">,
  key: string,
) {
  const ops = journal(db).filter(
    (o) => o.status === "Confirmed" && o.contract === contract,
  );
  const chosen = ops.find((o) => o.hash === key || o.reference === key);
  if (!chosen && /^0x[0-9a-f]{64}$/i.test(key)) {
    if (!contract) return [];
    const tx = await sdk.getTransactionByHash({ transactionHash: key });
    if (tx.type !== "user_transaction" || !tx.success) return [];
    return tx.events
      .filter((e) => e.type === moduleId + "::Recorded")
      .map((e) => {
        const d = e.data;
        const signer =
          Number(d.kind) === 2 || Number(d.kind) === 3
            ? d.recipient
            : d.creator;
        ensure(address(signer) === address(tx.sender), "Signer mismatch");
        return {
          hash: key,
          kind: Number(d.kind),
          version: Number(d.version),
          work: d.art,
          recipient: d.recipient,
          creator: d.creator,
          digest: d.digest,
          reference: d.reference,
          status:
            "Confirmed event only · local terms and file not compared · " +
            new Date(Number(d.at) * 1000).toISOString(),
        };
      });
  }
  const work = chosen?.work ?? key;
  const list = ops.filter(
    (o) => o.work === work && (o.kind < 2 || o.reference === chosen?.reference),
  );
  const a = s.works.find((w) => w.id === work);
  return Promise.all(
    list.map(async (o) => {
      let status = "";
      try {
        const date = await inspect(o);
        ensure(
          a &&
            a.hash ===
              ops.find((p) => p.work === work && p.kind === 0)?.args[4],
          "Artwork fingerprint mismatch",
        );
        if (o.kind === 0)
          ensure(
            o.art && digest([meta.parse(o.art), o.art.storage]) === o.reference,
            "Registration metadata mismatch",
          );
        else {
          const t = a.versions[o.version - 1];
          ensure(
            t && t.hash === o.args[4] && digest(terms.parse(t)) === t.hash,
            "Version hash mismatch",
          );
          if (o.kind >= 2) {
            const g = s.grants.find((x) => x.id === o.reference);
            ensure(
              g &&
                g.hash === t.hash &&
                g.v === o.version &&
                (g.scope.length ? digest(g.scope) : "") === o.args[7],
              "Receipt mismatch",
            );
          }
        }
        status = "Confirmed · event and local commitment match · " + date;
      } catch (e) {
        status =
          e instanceof Error && e.message.includes("mismatch")
            ? e.message
            : "Could not verify against Testnet";
      }
      return {
        kind: o.kind,
        hash: o.hash,
        work: o.work,
        version: o.version,
        sender: o.sender,
        creator: o.creator,
        recipient: o.recipient,
        digest: o.args[4],
        reference: o.reference,
        status,
      };
    }),
  );
}
export async function reconcile(
  db: DatabaseSync,
  account: string,
  id: string,
  hash: string,
  read: () => Pick<State, "works" | "grants"> & {
    history: { art: string; who: string; message: string }[];
  },
  save: (s: ReturnType<typeof read>) => void,
) {
  const find = () =>
    journal(db).find((o) => o.id === id && o.account === account);
  const op = find();
  ensure(op, "Unknown operation");
  if (op.status === "Confirmed") return;
  ensure(
    /^0x[0-9a-f]{64}$/i.test(hash),
    "Provide the submitted Aptos transaction hash",
  );
  ensure(!op.hash || op.hash === hash, "Already submitted");
  if (!op.hash) op.submitted = new Date().toISOString();
  op.hash = hash;
  op.status = "Submitted";
  persist(db, op);
  let date: string;
  try {
    date = await inspect(op);
  } catch (e) {
    const error = e instanceof Error ? e.message : "Unavailable";
    console.warn("Aptos reconciliation", id, error.slice(0, 90));
    if (find()?.status !== "Confirmed") {
      if (/aborted|missing|do not match/.test(error)) {
        op.status = "Failed";
        op.lastHash = hash;
        op.hash = "";
        persist(db, op);
        throw Error(error);
      }
      op.status = "Pending confirmation";
      persist(db, op);
    }
    throw Error("Awaiting confirmation. Recheck in Transactions.");
  }
  if (find()?.status === "Confirmed") return;
  ensure(
    !journal(db).some(
      (o) => o.id !== id && o.hash === hash && o.status === "Confirmed",
    ),
    "Transaction already indexed",
  );
  const s = read();
  let a = s.works.find((w) => w.id === op.work);
  if (op.art && !a) {
    a = op.art;
    a.date = date;
    s.works.unshift(a);
  }
  ensure(a, "Reconcile registration first");
  if (op.terms && a.versions[op.version - 1]?.hash !== op.terms.hash) {
    ensure(
      a.versions.length + 1 === op.version,
      "Reconcile earlier versions first",
    );
    a.versions.push({ ...op.terms, date });
  }
  const g = op.grant;
  if (g) {
    if (op.kind <= 3) g.accepted = date;
    if (g.status === "Issued") {
      g.issued = date;
      const days = a.versions[g.v - 1]!.days;
      g.expires = days
        ? new Date(Date.parse(date) + days * 86400000).toISOString()
        : "";
    }
    s.grants = [g, ...s.grants.filter((x) => x.id !== g.id)];
  }
  const message =
    date +
    " · " +
    a.title +
    " · " +
    (g
      ? "License " + g.status
      : op.terms
        ? "Published v" + op.version
        : "Registered on Aptos");
  for (const who of new Set([
    a.owner,
    ...(g
      ? [g.user]
      : ["", ...s.grants.filter((x) => x.art === a.id).map((x) => x.user)]),
  ]))
    s.history.unshift({ art: a.id, who, message });
  op.status = "Confirmed";
  op.date = date;
  db.exec("BEGIN IMMEDIATE");
  try {
    save(s);
    persist(db, op);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export function retry(
  db: DatabaseSync,
  user: string,
  wallet: string,
  id: string,
) {
  const o = journal(db).find(
    (x) => x.account === user && x.sender === wallet && x.id === id,
  );
  ensure(
    o && !o.hash && o.contract === contract,
    "Cannot retry this operation",
  );
  return transaction(o);
}
