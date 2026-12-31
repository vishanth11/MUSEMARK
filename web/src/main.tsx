import { createRoot } from "react-dom/client";
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/600.css";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "./gallery.css";
import { App } from "./App";
import { AptosWalletAdapterProvider } from "@aptos-labs/wallet-adapter-react";
import { Network } from "@aptos-labs/ts-sdk";
createRoot(document.getElementById("root")!).render(
  <AptosWalletAdapterProvider
    autoConnect
    disableTelemetry
    dappConfig={{ network: Network.TESTNET }}
    onError={() => window.dispatchEvent(new Event("wallet-error"))}
  >
    <App />
  </AptosWalletAdapterProvider>,
);
