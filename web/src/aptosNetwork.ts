import { Network } from "@aptos-labs/ts-sdk";

// Discovery, wallet adapter, balance checks and the API must use the same chain.
export const aptosNetwork = Network.TESTNET;
