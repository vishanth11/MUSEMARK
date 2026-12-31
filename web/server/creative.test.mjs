import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import sharp from "sharp";
import { Account, Aptos } from "@aptos-labs/ts-sdk";
import { template } from "../src/rights.ts";
process.env.NODE_ENV = "test";
process.env.LICENSEIT_TESTNET_MODULE =
  Account.generate().accountAddress.toStringLong();
const { creative } = await import("./creative.ts");
test("private registration, authorization, requests, immutable receipts and public lookup", async (t) => {
  // Only this process uses a test double. Never return a test hash from the app.
  const transactions = new Map();
  let chain = 2;
  t.mock.method(
    Aptos.prototype,
    "getAccountInfo",
    async ({ accountAddress }) => ({ authentication_key: accountAddress }),
  );
  t.mock.method(Aptos.prototype, "getLedgerInfo", async () => ({
    chain_id: chain,
  }));
  t.mock.method(Aptos.prototype, "getAccountModule", async () => ({
    abi: { exposed_functions: [{ name: "record", is_entry: true }] },
  }));
  t.mock.method(
    Aptos.prototype,
    "getTransactionByHash",
    async ({ transactionHash }) => transactions.get(transactionHash),
  );
  const app = express();
  app.use(creative);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(() => server.close());
  const root = "http://127.0.0.1:" + server.address().port + "/";
  async function send(path, cookie = "", body, expected = 200, auto = true) {
    const res = await fetch(root + path, {
      headers: { cookie, "Content-Type": "application/json", "X-Studio": "1" },
      method: body ? "POST" : "GET",
      body: JSON.stringify(body),
    });
    const data = await res.json();
    assert.equal(res.status, expected, JSON.stringify(data).slice(0, 120));
    if (auto && data.operation) {
      const {
        id,
        sender,
        data: { functionArguments: args },
      } = data.operation;
      const payload = Object.fromEntries(
        [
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
        ].map((k, i) => [k, args[i]]),
      );
      payload.at = String(Math.floor(Date.now() / 1000));
      const hash = Account.generate().accountAddress.toStringLong();
      const tx = {
        type: "user_transaction",
        sender,
        success: true,
        events: [
          {
            type: process.env.LICENSEIT_TESTNET_MODULE + "::rights::Recorded",
            data: payload,
          },
        ],
      };
      if (args[0] === 0) {
        assert.equal(
          (await send("")).works.some((w) => w.id === args[2]),
          false,
        );
        transactions.set(hash, {
          ...tx,
          sender: Account.generate().accountAddress.toStringLong(),
        });
        await send("confirm", cookie, { op: id, hash }, 400);
        assert.equal(
          (await send("")).works.some((w) => w.id === args[2]),
          false,
        );
      }
      transactions.set(hash, tx);
      assert.match(
        (await send("proof?id=" + hash))[0].status,
        /Confirmed event only/,
      );
      await send("confirm", cookie, { op: id, hash });
      await send("confirm", cookie, { op: id, hash });
      const proofs = await send("proof?id=" + hash);
      assert.ok(
        proofs.some((p) => p.hash === hash && p.status.startsWith("Confirmed")),
      );
    }
    return res.headers.get("set-cookie")?.split(";")[0] || data;
  }
  const join = (name) =>
    send("join", "", {
      email: name + "@example.org",
      password: crypto.randomUUID(),
      name,
      url: "",
      bio: "",
    });
  const owner = await join("owner"),
    other = await join("visitor");
  const info = {
    title: "Proof",
    category: "Test",
    created: "2026-01-01",
    description: "",
    tags: "",
    disclosure: "Human-created",
    details: "",
    parent: "",
    relation: "",
  };
  await send("register", owner, { ...info, bytes: "invalid" }, 400);
  const bytes = (
    await sharp({
      create: { width: 40, height: 40, channels: 3, background: "red" },
    })
      .png()
      .toBuffer()
  ).toString("base64");
  await send("register", owner, { ...info, bytes }, 400);
  for (const cookie of [owner, other]) {
    const account = Account.generate();
    const { message, nonce } = await send("challenge", cookie, {
      wallet: account.accountAddress.toStringLong(),
    });
    const signed = {
      publicKey: account.publicKey.toString(),
      signature: account
        .sign(
          new TextEncoder().encode(
            "APTOS\nmessage: " + message + "\nnonce: " + nonce,
          ),
        )
        .toString(),
    };
    await send("link", cookie, signed);
    await send("link", cookie, signed, 400);
  }
  chain = 1;
  await send("register", owner, { ...info, bytes }, 400);
  chain = 2;
  await send("register", owner, { ...info, bytes: "bad" }, 400);
  const draft = await send("register", owner, { ...info, bytes }, 200, false);
  await send("cancel", owner, { op: draft.operation.id, rejected: true });
  assert.equal(
    (await send("", owner)).chain.transactions[0].status,
    "Rejected by user",
  );
  assert.equal((await fetch(root + "image/" + draft.result)).status, 404);
  await send("retry", other, { op: draft.operation.id }, 400);
  await send("retry", owner, { op: draft.operation.id });
  const id = draft.result;
  const terms = { ...template(["Personal"]), id, v: 0 };
  await send("publish", other, terms, 400);
  await send("edit", other, { ...info, id }, 400);
  await send("publish", owner, terms);
  const work = (await send("")).works[0];
  assert.equal(work.bytes, undefined);
  const accept = {
    id,
    v: 1,
    hash: work.versions[0].hash,
    scope: [],
    note: "private",
  };
  await send("accept", other, { ...accept, scope: ["AI training"] }, 400);
  await send("accept", other, accept);
  const first = (await send("", other)).grants[0];
  assert.equal(first.status, "Issued");
  await send("publish", owner, { ...terms, v: 1, mode: "Approval" });
  await send("accept", other, accept, 400);
  const state = await send("?id=" + first.id);
  assert.equal(state.grants.length, 0);
  assert.equal(state.record.note, undefined);
  assert.equal(state.record.hash, accept.hash);
  for (const action of ["reject", "approve"]) {
    await send("accept", other, {
      ...accept,
      v: 2,
      hash: state.works[0].versions[1].hash,
    });
    const ticket = (await send("", owner)).grants[0].id;
    await send(action, other, { id, ticket }, 400);
    await send(action, owner, { id, ticket });
    assert.equal(
      (await send("", other)).grants[0].status,
      action === "approve" ? "Issued" : "Rejected",
    );
    await send(action, owner, { id, ticket }, 400);
  }
});
