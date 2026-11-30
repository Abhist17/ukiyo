import data from "@/data/unichain_edge.json";

type Row = { range: string; fees_all_usd: number; arb_loss_usd: number; naive_fees_minus_lvr_usd: number; edge_usd: number };

const money = (v: number) => `${v < 0 ? "−" : ""}$${Math.abs(v).toFixed(2)}`;

/**
 * Ukiyo's rules on real Unichain trades: a day of the busiest 0.05% ETH/USDC v4 pool, with each swap's real tip,
 * booked for $10,000 positions (backtest/unichain_edge.py). Fees and arbitrage loss do not depend on the bot cutoff;
 * Edge is shown at both ends of it.
 */
export function RealFlow() {
  const low = data.edge_by_cutoff["1"] as Row[];
  const high = data.edge_by_cutoff["10000000"] as Row[];
  return (
    <section className="block" id="real-flow">
      <div className="section-head">
        <div>
          <span className="eyebrow">Real traders · Unichain mainnet</span>
          <h2>On a real day of trading, arbitrage took back 39–64% of what fee APR reports</h2>
          <p>
            Every swap of the busiest 0.05% ETH/USDC pool on Unichain over 24 hours ({data.swaps.toLocaleString("en-US")}{" "}
            swaps), with each transaction&apos;s real tip, booked for $10,000 positions with exactly the hook&apos;s
            rules. The pool has no Ukiyo hook: nothing had to move to be measured.
          </p>
        </div>
      </div>
      <div className="card">
        <table className="board">
          <thead>
            <tr>
              <th className="l">Range</th>
              <th>Fee income (fee APR)</th>
              <th>Taken back by arbitrage</th>
              <th>Fees − LVR</th>
              <th className="edge-col">Ukiyo Edge</th>
            </tr>
          </thead>
          <tbody>
            {low.map((r, i) => (
              <tr key={r.range}>
                <td className="l">{r.range}</td>
                <td className="num">{money(r.fees_all_usd)}</td>
                <td className="num neg">
                  {money(-r.arb_loss_usd)} ({Math.round((r.arb_loss_usd / r.fees_all_usd) * 100)}%)
                </td>
                <td className="num">{money(r.naive_fees_minus_lvr_usd)}</td>
                <td className="num edge-col">
                  {money(r.edge_usd)} to {money(high[i].edge_usd)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="foot-note">
        Fees and the arbitrage loss use prices alone. Who is a bot is the open question on real Unichain flow: tips
        cluster at wallet defaults, so Edge is shown from a 1 wei cutoff (nearly every swap counts as arbitrage) to
        0.01 gwei. Run it on any pool: <code>ukiyo pool --pool POOL_ID --hours 24</code>.
      </p>
    </section>
  );
}
