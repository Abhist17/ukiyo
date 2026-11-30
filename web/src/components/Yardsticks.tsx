import data from "@/data/yardsticks.json";

type Summary = Record<string, { best: number; exact: number; pairs: number }>;

/**
 * Which yardstick should a vault pay its curator on? Fee APR, beating HODL, beating a passive full-range LP, and Edge,
 * each scored against true hedged P&L over five real years (backtest/yardsticks.py).
 */
export function Yardsticks() {
  const s = data.summary_5_years as Summary;
  return (
    <section className="block" id="yardsticks">
      <div className="section-head">
        <div>
          <span className="eyebrow">Five real years · every common yardstick</span>
          <h2>Pay a curator on the wrong number and you pay the wrong curator</h2>
          <p>
            The six curators, paid on each yardstick a vault could use, over BTC/USD 2024 and ETH/USDT 2021–2024 (nothing
            re-tuned), with a passive full-range LP beside them as the benchmark. Each yardstick is scored against the
            curators&apos; true hedged P&amp;L.
          </p>
        </div>
      </div>
      <div className="card">
        <table className="board">
          <thead>
            <tr>
              <th className="l">Yardstick</th>
              <th>Picks the true best curator</th>
              <th>Ranks all six in the true order</th>
              <th className="edge-col">Curator pairs ranked right</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(s).map(([name, v]) => (
              <tr key={name}>
                <td className="l">{name.startsWith("Ukiyo") ? <b>{name}</b> : name}</td>
                <td className="num">{v.best} of 5 years</td>
                <td className="num">{v.exact} of 5 years</td>
                <td className="num edge-col">{Math.round(v.pairs * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="foot-note">
        On BTC/USD 2024, beating HODL and beating a passive LP both rank the tight chaser last, though it truly earned 19
        bps a week (third), and neither puts last the one curator that truly lost money. Week by week every yardstick is
        noisy; over a year only Edge holds the true order. Reproduce: <code>backtest/yardsticks.py</code>.
      </p>
    </section>
  );
}
