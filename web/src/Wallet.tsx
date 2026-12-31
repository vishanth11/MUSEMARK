import { useWallet } from "@aptos-labs/wallet-adapter-react";
import { useEffect, useRef, useState } from "react";
import {
  EIP1193DerivedPublicKey,
  EIP1193PersonalSignature,
} from "@aptos-labs/derived-wallet-ethereum";
import { Aptos, AptosConfig } from "@aptos-labs/ts-sdk";
import { aptosNetwork } from "./aptosNetwork";
const aptos = new Aptos(new AptosConfig({ network: aptosNetwork }));
type Tx = {
  id: string;
  hash: string;
  sender: string;
  date: string;
  status: string;
  version: number;
  kind: number;
  work: string;
  reference: string;
  submitted?: string;
  lastHash?: string;
};
export type Chain = {
  contract: string;
  chainId: number;
  network: string;
  linked?: string;
  verified?: string;
  transactions: Tx[];
  lookup?: string;
  registered: string[];
  published: string[];
};
type Operation = {
  id: string;
  sender: string;
  data: {
    function: `0x${string}::rights::record`;
    functionArguments: (number | string | boolean)[];
  };
};
const kinds = [
  "Registration",
  "Publication",
  "Request",
  "Instant license",
  "Approval",
  "Rejection",
];
const short = (s: string) => s.slice(0, 7) + "…" + s.slice(-5);
function ExplorerLink({ hash }: { hash: string }) {
  return (
    <a
      className="blue"
      target="_blank"
      rel="noreferrer"
      href={"https://explorer.aptoslabs.com/txn/" + hash + "?network=testnet"}
    >
      {short(hash)} ↗
    </a>
  );
}
async function call(action: string, body: object) {
  const r = await fetch("/api/studio/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Studio": "1" },
    body: JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.error);
  return data;
}
export function useIdentity(
  chain: Chain | undefined,
  user: string | undefined,
  refresh: () => Promise<void>,
  fail: (s: string) => void,
  report: (s: string) => void,
) {
  const wallet = useWallet(),
    modal = useRef<HTMLDialogElement>(null);
  const [notice, set] = useState(""),
    [working, busy] = useState(false);
  const addr = wallet.account?.address.toStringLong() || "";
  const key = wallet.account?.publicKey;
  const derived =
    key && EIP1193DerivedPublicKey.isInstance(key) ? key : undefined;
  const detected = wallet.wallets
    .filter((w) => !/^Continue with (Apple|Google)$/i.test(w.name))
    .sort(
      (a, b) =>
        Number(/metamask/i.test(b.name)) - Number(/metamask/i.test(a.name)),
    );
  const hasMetaMask = detected.some((w) => /metamask/i.test(w.name));
  const [balance, setBalance] = useState<number>();
  async function checkFunds(sender: string) {
    const amount = await aptos
      .getAccountAPTAmount({ accountAddress: sender })
      .catch((e: unknown) => {
        if (e && typeof e === "object" && "status" in e && e.status === 404)
          return 0;
        return undefined;
      });
    if (current.current.addr === sender) setBalance(amount);
    return amount;
  }
  const match =
    !!chain &&
    wallet.network?.chainId === chain.chainId &&
    wallet.network?.name === chain.network;
  const verified = !!addr && addr === chain?.verified && match;
  const current = useRef({ addr, verified });
  current.current = { addr, verified };
  const prior = useRef(addr);
  useEffect(() => {
    setBalance(undefined);
    if (addr && match && derived) void checkFunds(addr);
    set("");
    if (prior.current && prior.current !== addr && user && chain?.verified) {
      void call("disconnect", {})
        .then(refresh)
        .catch(() => fail("Session refresh failed. Sign in again."));
    }
    prior.current = addr;
  }, [addr, match]);
  useEffect(() => {
    const handler = () =>
      set(
        "Wallet request declined or unavailable. Choose another wallet or try again.",
      );
    window.addEventListener("wallet-error", handler);
    return () => window.removeEventListener("wallet-error", handler);
  }, []);
  function guard() {
    if (!current.current.verified) {
      modal.current?.showModal();
      throw Error("Connect and verify your Testnet wallet before signing.");
    }
    if (!chain?.contract)
      throw Error(
        "Testnet rights module not configured. See the deployment guide.",
      );
  }
  async function authorize() {
    if (!wallet.account || !match) return;
    busy(true);
    try {
      const { message, nonce } = await call("challenge", { wallet: addr });
      const signed = await wallet.signMessage({
        message,
        nonce,
        address: false,
        application: false,
        chainId: false,
      });
      if (current.current.addr !== addr)
        throw Error("Wallet changed. Retry verification.");
      if (derived) {
        if (!(signed.signature instanceof EIP1193PersonalSignature))
          throw Error("Unexpected Ethereum signature type");
        await call("link", {
          signature: signed.signature.siweSignature,
          ethereumAddress: derived.ethereumAddress,
        });
      } else {
        await call("link", {
          signature: signed.signature.toString(),
          publicKey: wallet.account.publicKey.toString(),
        });
      }
      await refresh();
      modal.current?.close();
    } catch (e) {
      set(
        e instanceof Error
          ? e.message
          : "Signature declined. Retry from your connected wallet.",
      );
    } finally {
      busy(false);
    }
  }
  async function settle(op: string, hash: string) {
    localStorage.setItem("aptos:" + op, hash);
    for (let n = 0; n < 12; n++) {
      report("Confirming on Testnet · " + short(hash));
      try {
        await call("confirm", { op, hash });
        localStorage.removeItem("aptos:" + op);
        await refresh();
        return;
      } catch (e) {
        if (
          e instanceof Error &&
          /aborted|missing|do not match/.test(e.message)
        )
          localStorage.removeItem("aptos:" + op);
        if (
          !(e instanceof Error) ||
          !e.message.startsWith("Awaiting") ||
          n === 11
        )
          throw e;
      }
      await new Promise((resolve) => setTimeout(resolve, 1600));
    }
  }
  async function sign(op: Operation) {
    guard();
    if (
      current.current.addr !== op.sender ||
      op.data.function !== chain?.contract + "::rights::record"
    )
      throw Error(
        "Unexpected signer or deployment. Reconnect the linked wallet.",
      );
    report(
      "Review " +
        kinds[Number(op.data.functionArguments[0])] +
        " in your wallet",
    );
    let hash: string;
    try {
      if (derived) {
        if ((await checkFunds(op.sender)) === 0)
          throw Error("Insufficient balance");
        const transaction = await aptos.transaction.build.simple({
          sender: op.sender,
          data: op.data,
        });
        const checkSigner = () => {
          if (
            !current.current.verified ||
            current.current.addr !== op.sender ||
            transaction.rawTransaction.chain_id.chainId !== chain?.chainId
          )
            throw Error(
              "Wallet or Aptos network changed. Reconnect and verify ownership.",
            );
        };
        checkSigner();
        const { authenticator } = await wallet.signTransaction({
          transactionOrPayload: transaction,
        });
        checkSigner();
        hash = (
          await aptos.transaction.submit.simple({
            transaction,
            senderAuthenticator: authenticator,
          })
        ).hash;
      } else {
        hash = (await wallet.signAndSubmitTransaction({ data: op.data })).hash;
      }
    } catch (e) {
      const rejected = /reject|cancel|declin|4001/i.test(String(e));
      await call("cancel", { op: op.id, rejected }).catch(() => {});
      if (e instanceof Error && e.message.startsWith("Wallet or Aptos network"))
        throw e;
      throw Error(
        rejected
          ? "Signature rejected. Resume in Transactions."
          : /gas|insufficient|balance/i.test(String(e))
            ? "Insufficient gas. Fund the Aptos Testnet address shown in Wallet identity, then retry in Transactions."
            : "Signing interrupted. Check Transactions before retrying.",
      );
    }
    await settle(op.id, hash);
    if (derived) void checkFunds(op.sender);
  }
  function button() {
    return (
      <button
        type="button"
        className="walletButton"
        onClick={() => modal.current?.showModal()}
      >
        <i />
        {addr
          ? wallet.wallet?.name.replace(" (Ethereum)", "") +
            " · " +
            short(addr) +
            " · " +
            (wallet.network?.name || "Unknown")
          : "Connect Wallet"}
      </button>
    );
  }
  function dialog() {
    return (
      <dialog ref={modal} className="walletDialog">
        <div className="between">
          <small>Aptos / Testnet</small>
          <button onClick={() => modal.current?.close()}>Close ×</button>
        </div>
        <h2>{addr ? "Wallet identity" : "Connect Wallet"}</h2>
        <p>
          Sign artwork registrations and license decisions on Aptos. Browsing
          and verification are public.
        </p>
        {addr ? (
          <>
            <h3>
              {wallet.wallet?.name} · {wallet.network?.name}
            </h3>
            <small>
              {derived ? "Derived Aptos X-Chain account" : "Aptos account"}
            </small>
            <p>{addr}</p>
            {derived && (
              <>
                <small>Ethereum identity</small>
                <p>{derived.ethereumAddress}</p>
                {match && (
                  <p>
                    {balance === undefined
                      ? "Balance unavailable"
                      : (balance / 1e8).toLocaleString(undefined, {
                          maximumFractionDigits: 8,
                        }) + " APT"}{" "}
                    · Gas is paid in Testnet APT.{" "}
                    <a
                      className="blue"
                      href="https://aptos.dev/network/faucet"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Fund the derived Aptos address ↗
                    </a>
                  </p>
                )}
              </>
            )}
            {!match ? (
              <p>
                {derived
                  ? "Aptos network mismatch. Disconnect and reconnect to this Testnet app."
                  : "Unsupported network. Switch to Aptos Testnet in your wallet."}
              </p>
            ) : !user ? (
              <a href="#login" onClick={() => modal.current?.close()}>
                Sign in to link your account ↗
              </a>
            ) : verified ? (
              <strong>Verified for this session</strong>
            ) : chain?.linked && chain.linked !== addr ? (
              <p>Switch to your linked account {short(chain.linked)}.</p>
            ) : (
              <button disabled={working} className="btn" onClick={authorize}>
                {working
                  ? "Waiting for signature…"
                  : chain?.linked
                    ? "Verify ownership"
                    : "Sign to link permanently"}
              </button>
            )}
            <div className="row">
              <button
                onClick={() =>
                  navigator.clipboard.writeText(addr).then(
                    () => set("Copied address"),
                    () => set("Select the address above to copy."),
                  )
                }
              >
                Copy Aptos address
              </button>
              <button onClick={() => wallet.disconnect()}>Disconnect</button>
            </div>
            <a
              href="#transactions"
              onClick={() => modal.current?.close()}
              className="blue"
            >
              Transaction history ↗
            </a>
          </>
        ) : (
          <>
            {detected.map((w) => (
              <button
                key={w.name}
                className="choice"
                onClick={() => {
                  set("Opening " + w.name + "…");
                  wallet.connect(w.name);
                }}
              >
                <img src={w.icon} alt="" />
                {w.name} ↗
              </button>
            ))}
            {!hasMetaMask && (
              <div className="identity">
                <strong>MetaMask · Not detected</strong>
                <p>
                  Open this page in the browser where MetaMask is enabled.
                  Unlock it, allow access to this site and reload.
                </p>
                <a
                  className="blue"
                  href="https://metamask.io/download/"
                  target="_blank"
                  rel="noreferrer"
                >
                  Get MetaMask ↗
                </a>
              </div>
            )}
            <p>
              MetaMask signs for a derived Aptos Testnet account. No Ethereum
              transaction or network setup is needed. Petra and other native
              Ed25519 wallets are optional.
            </p>
          </>
        )}
        {notice && <p role="alert">{notice}</p>}
      </dialog>
    );
  }
  function panel(full = false) {
    const records = chain?.transactions || [],
      confirmed = records.filter(
        (x) => x.status === "Confirmed" && x.sender === addr,
      );
    return (
      <div className="identity">
        <div className="between">
          <small>
            {verified
              ? "Verified wallet"
              : addr
                ? match
                  ? "Verify ownership"
                  : "Unsupported network"
                : "Wallet disconnected"}{" "}
            / Aptos Testnet
          </small>
          {button()}
        </div>
        {addr && (
          <p>
            {wallet.wallet?.name} ·{" "}
            {derived ? "Derived Aptos account" : "Aptos account"} ·{" "}
            {wallet.network?.name} <br />
            {addr}{" "}
            {match && (
              <a
                className="blue"
                href={
                  "https://explorer.aptoslabs.com/account/" +
                  addr +
                  "?network=testnet"
                }
                target="_blank"
                rel="noreferrer"
              >
                Explorer ↗
              </a>
            )}
          </p>
        )}
        {!chain?.contract && (
          <p>Testnet deployment required · Blockchain writes unavailable</p>
        )}
        {full && (
          <>
            <p>
              {confirmed.filter((t) => !t.kind).length} registrations ·{" "}
              {confirmed.filter((t) => t.kind === 1).length} published versions
              · {linkHistory()}
            </p>
            {records.slice(0, 3).map((t) => (
              <p key={t.id}>
                {kinds[t.kind]} · {t.status}{" "}
                {t.hash && <ExplorerLink hash={t.hash} />}
              </p>
            ))}
          </>
        )}
      </div>
    );
  }
  function linkHistory() {
    return (
      <a href="#transactions" className="blue">
        Transactions ↗
      </a>
    );
  }
  function transactions() {
    async function resume(t: Tx, hash: string) {
      busy(true);
      try {
        if (hash) await settle(t.id, hash);
        else {
          guard();
          await sign((await call("retry", { op: t.id })).operation);
        }
      } catch (e) {
        fail(e instanceof Error ? e.message : "Unable to reconcile");
      } finally {
        busy(false);
        await refresh();
      }
    }
    return (
      <>
        <h2>Transactions</h2>
        {panel()}
        {!chain?.transactions.length && <p>No wallet activity yet.</p>}
        {chain?.transactions.map((t) => (
          <article key={t.id}>
            <small>{t.date} / Testnet</small>
            <h3>
              {kinds[t.kind]} · {t.status}
            </h3>
            <p>
              Artwork {t.work} · v{t.version}
              <br />
              Reference {t.reference}
              <br />
              Signer {t.sender}
            </p>
            {t.submitted && <p>Submitted {t.submitted}</p>}
            {t.lastHash && (
              <p>
                Previous attempt <ExplorerLink hash={t.lastHash} />
              </p>
            )}
            {t.hash && <ExplorerLink hash={t.hash} />}
            {t.status === "Confirmed" ? (
              <a className="blue" href={"#verify/" + t.hash}>
                {" "}
                Inspect proof →
              </a>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const hash = String(
                    new FormData(e.currentTarget).get("hash") || "",
                  );
                  if (
                    hash ||
                    confirm(
                      "Only retry if your wallet did not submit this action. Continue?",
                    )
                  )
                    resume(t, hash);
                }}
              >
                <input
                  name="hash"
                  readOnly={!!t.hash}
                  defaultValue={
                    t.hash || localStorage.getItem("aptos:" + t.id) || ""
                  }
                  placeholder="Paste submitted hash, or leave blank to sign again"
                />
                <button disabled={working}>
                  {working
                    ? "Checking…"
                    : t.hash
                      ? "Recheck confirmation"
                      : "Recover or retry"}
                </button>
              </form>
            )}
          </article>
        ))}
      </>
    );
  }
  return { guard, sign, button, dialog, panel, transactions };
}
type Proof = Tx & { creator: string; recipient: string; digest: string };
export function Proofs({ lookup }: { lookup: string }) {
  const [list, set] = useState<Proof[]>(),
    [error, fail] = useState(false);
  useEffect(() => {
    let valid = true;
    set(undefined);
    fail(false);
    fetch("/api/studio/proof?id=" + encodeURIComponent(lookup))
      .then((r) => {
        if (!r.ok) throw Error("Unavailable");
        return r.json();
      })
      .then((data) => {
        if (valid) set(data);
      })
      .catch(() => fail(true));
    return () => {
      valid = false;
    };
  }, [lookup]);
  return (
    <div className="identity">
      <small>Blockchain verification / Aptos Testnet</small>
      {error
        ? "Verification unavailable"
        : !list
          ? "Checking ledger…"
          : !list.length
            ? "No confirmed record indexed for this identifier."
            : list.map((p) => (
                <details key={p.hash} open>
                  <summary>
                    {kinds[p.kind]} · v{p.version} · {p.status}
                  </summary>
                  <p>
                    Artwork {p.work}
                    <br />
                    Creator {p.creator}
                    {p.kind >= 2 && (
                      <>
                        <br />
                        Licensee {p.recipient}
                      </>
                    )}
                    <br />
                    SHA-256 {p.digest}
                    <br />
                    Reference {p.reference}
                  </p>
                  <ExplorerLink hash={p.hash} />
                </details>
              ))}
    </div>
  );
}
