"use client";

import { useAccount, useBalance } from "wagmi";
import { formatEther, parseEther } from "viem";
import { tokenAbi } from "@/lib/abi";
import { CHAIN, DEP, short, CHAIN_LABEL } from "@/lib/chain";
import { useTx } from "./useTx";
import { TxStatus } from "./TxStatus";

/** Free test tokens: the demo's tBTC and tUSD can be minted by anyone. */
export function FaucetTab() {
  const { address, isConnected, chainId } = useAccount();
  const tx = useTx();
  const ready = isConnected && chainId === CHAIN.id;
  const gas = useBalance({ address, chainId: CHAIN.id, query: { enabled: !!address, refetchInterval: 10_000 } });
  // A mint is ~51k gas; wallets check the worst-case fee before sending, so below this they refuse with no reason
  // a newcomer understands. 0.000001 ETH covers a mint with margin at Unichain Sepolia's gas prices.
  const lowGas = ready && gas.data !== undefined && gas.data.value < parseEther("0.000001");
  const mint = (token: `0x${string}`, sym: string, amount: string) =>
    tx.send(`Mint ${amount} ${sym}`, { address: token, abi: tokenAbi, functionName: "mint", args: [address!, parseEther(amount)] });

  return (
    <div className="panel narrow">
      <div className="panel-head">
        <h2>Test tokens</h2>
        <span className="muted sm">{CHAIN_LABEL}</span>
      </div>
      <p className="fine">
        The demo pool trades two test tokens anyone can mint. They have no value. You also need a little {CHAIN.nativeCurrency.symbol} on {CHAIN_LABEL} for gas.
      </p>
      {CHAIN.id === 1301 && (
        <p className="fine">
          No {CHAIN.nativeCurrency.symbol} there yet? Free test {CHAIN.nativeCurrency.symbol} for {CHAIN_LABEL}:{" "}
          <a href="https://faucet.quicknode.com/unichain/sepolia" target="_blank" rel="noreferrer">QuickNode</a>
          {" · "}
          <a href="https://www.alchemy.com/faucets/unichain-sepolia" target="_blank" rel="noreferrer">Alchemy</a>
          {" · "}
          <a href="https://console.optimism.io/faucet" target="_blank" rel="noreferrer">Superchain faucet</a>
          {" · "}
          <a href="https://docs.unichain.org/docs/tools/faucets" target="_blank" rel="noreferrer">all faucets</a>
          . A tiny amount covers every step of the demo.
        </p>
      )}
      {lowGas && (
        <p className="callout warn-gas" role="status">
          Your wallet has {Number(formatEther(gas.data!.value)).toPrecision(2)} {CHAIN.nativeCurrency.symbol} on {CHAIN_LABEL}, not
          enough to pay for a mint. Get a little free test {CHAIN.nativeCurrency.symbol} from one of the faucets above first.
        </p>
      )}
      <div className="faucet">
        {[
          { sym: "tBTC", addr: DEP!.btc, amount: "10" },
          { sym: "tUSD", addr: DEP!.usd, amount: "500000" },
        ].map((t) => (
          <div className="faucet-row" key={t.sym}>
            <div>
              <b>{t.sym}</b>
              <span className="mono muted sm">{short(t.addr)}</span>
            </div>
            <button className="btn sm" disabled={!ready || tx.state.status === "pending"} onClick={() => mint(t.addr, t.sym, t.amount)}>
              Mint {Number(t.amount).toLocaleString("en-US")}
            </button>
          </div>
        ))}
      </div>
      {!ready && <p className="fine">Connect a wallet on {CHAIN_LABEL} to mint.</p>}
      <TxStatus s={tx.state} />
    </div>
  );
}
