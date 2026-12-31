import { createRoot } from "react-dom/client";
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/600.css";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "./gallery.css";
import { App } from "./App";
import { AptosWalletAdapterProvider } from "@aptos-labs/wallet-adapter-react";
import { setupAutomaticEthereumWalletDerivation } from "@aptos-labs/derived-wallet-ethereum";
import { aptosNetwork } from "./aptosNetwork";

// Register EIP-6963 providers before the adapter enumerates AIP-62 wallets.
const unregister = setupAutomaticEthereumWalletDerivation({
  defaultNetwork: aptosNetwork,
});
import.meta.hot?.dispose(unregister);
createRoot(document.getElementById("root")!).render(
  <AptosWalletAdapterProvider
    autoConnect
    disableTelemetry
    dappConfig={{ network: aptosNetwork, crossChainWallets: true }}
    onError={() => window.dispatchEvent(new Event("wallet-error"))}
  >
    <App />
  </AptosWalletAdapterProvider>,
);
