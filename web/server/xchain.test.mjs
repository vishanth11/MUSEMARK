import { test } from "node:test";
import assert from "node:assert/strict";
import { Wallet, verifyMessage } from "ethers";
import {
  Account,
  ChainId,
  EntryFunction,
  RawTransaction,
  SimpleTransaction,
  TransactionPayloadEntryFunction,
  AccountAuthenticatorAbstraction,
  NetworkToChainId,
} from "@aptos-labs/ts-sdk";
import {
  EIP1193DerivedPublicKey,
  defaultEthereumAuthenticationFunction as authenticationFunction,
  createMessageForEthereumTransaction,
  createAccountAuthenticatorForEthereumTransaction,
} from "@aptos-labs/derived-wallet-ethereum";
import { challenge, authenticate } from "./aptos.ts";
import { aptosNetwork } from "../src/aptosNetwork.ts";

const domain = "localhost:5174",
  uri = "http://" + domain;
function derive(signer, host = domain) {
  return new EIP1193DerivedPublicKey({
    ethereumAddress: signer.address,
    domain: host,
    authenticationFunction,
  })
    .authKey()
    .derivedAddress();
}
test("X-Chain identity requires the signed challenge, originating host and matching derived account", async () => {
  const signer = Wallet.createRandom(),
    other = Wallet.createRandom();
  const account = derive(signer).toStringLong();
  const issue = async (origin = uri) => {
    const { message, nonce } = challenge("token", "user", account, origin);
    return signer.signMessage(
      "APTOS\nmessage: " + message + "\nnonce: " + nonce,
    );
  };
  const proof = await issue();
  assert.equal(
    await authenticate("token", proof, undefined, signer.address),
    account,
  );
  await assert.rejects(
    authenticate("token", proof, undefined, signer.address),
    /already used/,
  );
  await assert.rejects(
    authenticate(
      "token",
      await issue("http://localhost:5173"),
      undefined,
      signer.address,
    ),
    /address mismatch/,
  );
  await assert.rejects(
    authenticate("token", await issue(), undefined, other.address),
    /address mismatch/,
  );
  await issue();
  await assert.rejects(
    authenticate("token", proof, undefined, signer.address),
    /Invalid Ethereum signature/,
  );
});
test("offline Ethereum signature binds the Aptos Testnet sender and Move entry function", async () => {
  const signer = Wallet.createRandom();
  const sender = derive(signer);
  const publisher = Account.generate().accountAddress;
  const entry = EntryFunction.build(
    publisher.toString() + "::rights",
    "record",
    [],
    [],
  );
  const rawTransaction = new SimpleTransaction(
    new RawTransaction(
      sender,
      0n,
      new TransactionPayloadEntryFunction(entry),
      10000n,
      100n,
      BigInt(Math.floor(Date.now() / 1000) + 60),
      new ChainId(NetworkToChainId[aptosNetwork]),
    ),
  );
  const issuedAt = new Date();
  const { siweMessage, signingMessageDigest } =
    createMessageForEthereumTransaction({
      rawTransaction,
      ethereumAddress: signer.address,
      authenticationFunction,
      domain,
      uri,
      issuedAt,
    });
  assert.match(siweMessage, /rights::record/);
  assert.match(siweMessage, /Chain ID: 2/);
  const signature = await signer.signMessage(siweMessage);
  assert.equal(verifyMessage(siweMessage, signature), signer.address);
  const auth = createAccountAuthenticatorForEthereumTransaction(
    signature,
    signer.address,
    domain,
    "http",
    authenticationFunction,
    signingMessageDigest,
    issuedAt,
  );
  assert.ok(auth instanceof AccountAuthenticatorAbstraction);
  assert.ok(auth.bcsToBytes().length > 65);
});
