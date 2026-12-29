import { useMemo, useState } from "react";
import { useI18n, LOCALE_TAG } from "@/core/i18n/I18nProvider";
import { isoToAcademyWallClock } from "@/core/time/academyTime";
import { SearchableSelect } from "@/shared/components/SearchableSelect";
import type { Pair } from "../teachers/copy";
import type { NewCount, NewStudentStatsDto } from "./api";
import { useNewStudentStats } from "./hooks";
import { ST } from "./newStudentStatsCopy";
import { SRC } from "./sourceCopy";
import {
  monthDay,
  rangeFor,
  type RangeKey,
  type StatsRange,
} from "./newStudentStatsRanges";
import "./new-student-stats.css";

const PRESETS: Array<{ key: Exclude<RangeKey, "custom">; label: Pair }> = [
  { key: "thisMonth", label: ST.presetThisMonth },
  { key: "lastMonth", label: ST.presetLastMonth },
  { key: "three", label: ST.presetThree },
  { key: "year", label: ST.presetYear },
];

/** +3 / −2 / 0, always left to right so the sign stays at the figure. */
function Delta({ n }: { n: number }) {
  const { number } = useI18n();
  const tone = n > 0 ? "up" : n < 0 ? "down" : "flat";
  return (
    <span className={`nss-delta nss-delta--${tone}`} dir="ltr">
      {n > 0 ? "+" : n < 0 ? "−" : ""}
      {number(Math.abs(n))}
    </span>
  );
}

/**
 * New families and new students on the New Students page: this month on top, a supervisor
 * filter, a period against the one before, and month by month with a chart. The counting rule
 * (one student, once, on the day they first joined) is the server's; this only reads it.
 */
export function NewStudentStats() {
  const { locale, number } = useI18n();
  const tx = (p: Pair) => (locale === "ar" ? p.ar : p.en);
  const today = useMemo(
    () => isoToAcademyWallClock(new Date().toISOString()).date,
    [],
  );
  const [preset, setPreset] = useState<RangeKey>("thisMonth");
  const [range, setRange] = useState<StatsRange>(() =>
    rangeFor("thisMonth", today),
  );
  const [supervisorId, setSupervisorId] = useState("");
  const q = useNewStudentStats({
    ...range,
    ...(supervisorId ? { supervisorId } : {}),
  });
  const monthName = useMemo(() => {
    const f = new Intl.DateTimeFormat(LOCALE_TAG[locale], {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
    return (month: string) => f.format(new Date(monthDay(month)));
  }, [locale]);
  const dayName = useMemo(() => {
    const f = new Intl.DateTimeFormat(LOCALE_TAG[locale], {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
    return (day: string) => f.format(new Date(`${day}T00:00:00Z`));
  }, [locale]);

  const choose = (key: Exclude<RangeKey, "custom">) => {
    setPreset(key);
    setRange(rangeFor(key, today));
  };
  const custom = (next: Partial<StatsRange>) => {
    setPreset("custom");
    const merged = { from: range.from, to: range.to, ...next };
    if (merged.from > merged.to) return;
    setRange(merged); // a hand-picked period is compared with the same number of days before
  };

  const d: NewStudentStatsDto | undefined = q.data;
  return (
    <section
      className={`sheet nss${q.isPlaceholderData ? " nss--stale" : ""}`}
      aria-label={tx(ST.title)}
      aria-busy={q.isPlaceholderData}
    >
      {q.isLoading && !d && (
        <p className="nss-muted" aria-busy="true">
          …
        </p>
      )}
      {q.error && !d && (
        // The board below must stay usable when the numbers cannot load: say so in one quiet line.
        <p className="nss-muted nss-fail" role="status">
          {tx(ST.loadError)}{" "}
          <button
            type="button"
            className="nss-chip"
            onClick={() => void q.refetch()}
          >
            {tx(ST.retry)}
          </button>
        </p>
      )}
      {d && (
        <>
          <div className="nss-head">
            <div>
              <h2 className="nss-title">{tx(ST.title)}</h2>
              <p className="nss-rule">{tx(ST.rule)}</p>
            </div>
            <div className="nss-tiles" data-testid="nss-this-month">
              <Figure
                label={`${tx(ST.mainTitle)}: ${tx(ST.families)}`}
                value={number(d.thisMonth.by.trial.families)}
                sub={monthName(d.thisMonth.month)}
                testid="nss-month-families"
              />
              <Figure
                label={`${tx(ST.mainTitle)}: ${tx(ST.students)}`}
                value={number(d.thisMonth.by.trial.students)}
                sub={monthName(d.thisMonth.month)}
                testid="nss-month-students"
              />
              <Figure
                label={`${tx(ST.transferredTitle)}: ${tx(ST.families)}`}
                value={number(d.thisMonth.by.transferred.families)}
                sub={monthName(d.thisMonth.month)}
                testid="nss-month-transferred-families"
              />
              <Figure
                label={`${tx(ST.transferredTitle)}: ${tx(ST.students)}`}
                value={number(d.thisMonth.by.transferred.students)}
                sub={monthName(d.thisMonth.month)}
                testid="nss-month-transferred-students"
              />
            </div>
          </div>

          {(d.thisMonth.by.trial_unpaid.students > 0 ||
            d.thisMonth.by.entered.students > 0) && (
            <p className="nss-muted" data-testid="nss-apart">
              {tx(ST.apart)}: {number(d.thisMonth.by.trial_unpaid.students)}{" "}
              {tx(ST.notPaid)}
              {" · "}
              {number(d.thisMonth.by.entered.students)} {tx(ST.byHand)}
            </p>
          )}

          <div className="nss-controls">
            <div className="field nss-field">
              <label className="field__label" htmlFor="nss-sup">
                {tx(ST.supervisor)}
              </label>
              <SearchableSelect
                id="nss-sup"
                className="select"
                value={supervisorId}
                onValueChange={setSupervisorId}
                placeholder={tx(ST.supervisorSearch)}
              >
                <option value="">{tx(ST.allSupervisors)}</option>
                {d.supervisors.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </SearchableSelect>
            </div>
            <div className="nss-range" role="group" aria-label={tx(ST.range)}>
              {PRESETS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  className={`nss-chip${preset === p.key ? " nss-chip--on" : ""}`}
                  aria-pressed={preset === p.key}
                  onClick={() => choose(p.key)}
                >
                  {tx(p.label)}
                </button>
              ))}
            </div>
            <div className="nss-dates">
              <div className="field nss-field">
                <label className="field__label" htmlFor="nss-from">
                  {tx(ST.from)}
                </label>
                <input
                  id="nss-from"
                  type="date"
                  className="input"
                  value={range.from}
                  max={range.to}
                  onChange={(e) =>
                    e.target.value &&
                    custom({
                      from: e.target.value,
                      compareFrom: undefined,
                      compareTo: undefined,
                    })
                  }
                />
              </div>
              <div className="field nss-field">
                <label className="field__label" htmlFor="nss-to">
                  {tx(ST.to)}
                </label>
                <input
                  id="nss-to"
                  type="date"
                  className="input"
                  value={range.to}
                  min={range.from}
                  onChange={(e) =>
                    e.target.value &&
                    custom({
                      to: e.target.value,
                      compareFrom: undefined,
                      compareTo: undefined,
                    })
                  }
                />
              </div>
            </div>
          </div>

          <h3 className="nss-h3">{tx(ST.compare)}</h3>
          <div className="nss-scroll">
            <table className="table nss-table" data-testid="nss-compare">
              <thead>
                <tr>
                  <th scope="col">
                    <span className="sr-only">{tx(ST.range)}</span>
                  </th>
                  <th scope="col" className="nss-num">
                    {tx(ST.families)}
                  </th>
                  <th scope="col" className="nss-num">
                    {tx(ST.students)}
                  </th>
                </tr>
              </thead>
              <tbody>
                <Row
                  label={tx(ST.period)}
                  sub={`${dayName(d.period.from)} – ${dayName(d.period.to)}`}
                  c={d.period.current}
                />
                <Row
                  label={tx(ST.previous)}
                  sub={`${dayName(d.period.previous.from)} – ${dayName(d.period.previous.to)}`}
                  c={d.period.previous}
                />
                <tr className="nss-diff">
                  <th scope="row">{tx(ST.difference)}</th>
                  <td className="nss-num">
                    <Delta n={d.period.diff.families} />
                  </td>
                  <td className="nss-num">
                    <Delta n={d.period.diff.students} />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <h3 className="nss-h3">{tx(ST.bySource)}</h3>
          <div className="nss-scroll">
            <table className="table nss-table" data-testid="nss-by-source">
              <thead>
                <tr>
                  <th scope="col">
                    <span className="sr-only">{tx(ST.source)}</span>
                  </th>
                  <th scope="col" className="nss-num">
                    {tx(ST.families)}
                  </th>
                  <th scope="col" className="nss-num">
                    {tx(ST.students)}
                  </th>
                </tr>
              </thead>
              <tbody>
                {(
                  ["trial", "transferred", "trial_unpaid", "entered"] as const
                ).map((k) => {
                  const cur = d.period.current.by[k];
                  const prev = d.period.previous.by[k];
                  return (
                    <tr key={k} data-source={k}>
                      <th scope="row">{tx(SRC[k].label)}</th>
                      <td className="nss-num">
                        {number(cur.families)}{" "}
                        <small className="nss-vs">
                          <Delta n={cur.families - prev.families} />
                        </small>
                      </td>
                      <td className="nss-num">
                        {number(cur.students)}{" "}
                        <small className="nss-vs">
                          <Delta n={cur.students - prev.students} />
                        </small>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="nss-muted">{tx(ST.bySourceHint)}</p>

          {supervisorId && (
            <div className="nss-people" data-testid="nss-people">
              <h3 className="nss-h3">{tx(ST.people)}</h3>
              {d.people.length === 0 ? (
                <p className="nss-muted">{tx(ST.peopleNone)}</p>
              ) : (
                <div className="nss-scroll">
                  <table className="table nss-table">
                    <thead>
                      <tr>
                        <th scope="col">{tx(ST.students)}</th>
                        <th scope="col">{tx(ST.family)}</th>
                        <th scope="col">{tx(ST.joined)}</th>
                        <th scope="col">{tx(ST.source)}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.people.map((p) => (
                        <tr key={p.learnerId}>
                          <th scope="row">
                            <bdi>{p.name}</bdi>
                          </th>
                          <td>
                            <bdi>{p.familyName}</bdi>
                          </td>
                          <td>{dayName(p.joinedOn)}</td>
                          <td>{p.source ? tx(SRC[p.source].label) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          <h3 className="nss-h3">{tx(ST.monthly)}</h3>
          <p className="nss-muted">{tx(ST.monthlyHint)}</p>
          <Chart d={d} label={tx(ST.chartLabel)} monthName={monthName} />
          <div className="nss-scroll">
            <table className="table nss-table" data-testid="nss-months">
              <thead>
                <tr>
                  <th scope="col" className="nss-wrap">
                    {tx(ST.month)}
                  </th>
                  <th scope="col" className="nss-num">
                    {tx(ST.families)}
                  </th>
                  <th scope="col" className="nss-num">
                    {tx(ST.students)}
                  </th>
                  <th scope="col" className="nss-num nss-wrap">
                    {tx(ST.diffFamilies)}
                  </th>
                  <th scope="col" className="nss-num nss-wrap">
                    {tx(ST.diffStudents)}
                  </th>
                  <th scope="col" className="nss-num nss-wrap">
                    {tx(ST.transferredCol)}
                  </th>
                  <th scope="col" className="nss-num nss-wrap">
                    {tx(ST.apartCol)}
                  </th>
                </tr>
              </thead>
              <tbody>
                {[...d.months].reverse().map((m) => (
                  <tr key={m.month}>
                    <th scope="row" className="nss-wrap">
                      {monthName(m.month)}
                    </th>
                    <td className="nss-num">{number(m.by.trial.families)}</td>
                    <td className="nss-num">{number(m.by.trial.students)}</td>
                    <td className="nss-num">
                      <Delta n={m.diff.families} />
                    </td>
                    <td className="nss-num">
                      <Delta n={m.diff.students} />
                    </td>
                    <td className="nss-num" dir="ltr">
                      {number(m.by.transferred.families)} /{" "}
                      {number(m.by.transferred.students)}
                    </td>
                    <td className="nss-num">
                      {number(
                        m.by.trial_unpaid.students + m.by.entered.students,
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {d.noJoinDate.students > 0 && (
            <p className="nss-note" data-testid="nss-no-date">
              <strong>{number(d.noJoinDate.students)}</strong>{" "}
              {tx(ST.noJoinDate).replace(
                "{families}",
                number(d.noJoinDate.families),
              )}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function Figure({
  label,
  value,
  sub,
  testid,
}: {
  label: string;
  value: string;
  sub: string;
  testid: string;
}) {
  return (
    <div className="nss-tile">
      <span className="nss-tile__label">{label}</span>
      <span className="nss-tile__value" data-testid={testid}>
        {value}
      </span>
      <span className="nss-tile__sub">{sub}</span>
    </div>
  );
}

function Row({ label, sub, c }: { label: string; sub: string; c: NewCount }) {
  const { number } = useI18n();
  return (
    <tr>
      <th scope="row">
        {label}
        <span className="nss-rowsub">{sub}</span>
      </th>
      <td className="nss-num">{number(c.families)}</td>
      <td className="nss-num">{number(c.students)}</td>
    </tr>
  );
}

/** Two bars a month (families, students), oldest first so the newest sits at the reading end. The table below holds the same figures. */
function Chart({
  d,
  label,
  monthName,
}: {
  d: NewStudentStatsDto;
  label: string;
  monthName: (m: string) => string;
}) {
  const { locale, number } = useI18n();
  const top = Math.max(
    1,
    ...d.months.flatMap((m) => [
      m.by.trial.families,
      m.by.trial.students,
      m.by.transferred.students,
    ]),
  );
  const short = (m: string) =>
    new Intl.DateTimeFormat(LOCALE_TAG[locale], {
      month: "short",
      timeZone: "UTC",
    }).format(new Date(monthDay(m)));
  return (
    <div
      className="nss-chart"
      role="img"
      aria-label={label}
      data-testid="nss-chart"
    >
      <div className="nss-legend" aria-hidden="true">
        <span>
          <i className="nss-dot nss-dot--f" />
          {locale === "ar"
            ? `${ST.mainTitle.ar}: ${ST.families.ar}`
            : `${ST.mainTitle.en}: ${ST.families.en}`}
        </span>
        <span>
          <i className="nss-dot nss-dot--s" />
          {locale === "ar"
            ? `${ST.mainTitle.ar}: ${ST.students.ar}`
            : `${ST.mainTitle.en}: ${ST.students.en}`}
        </span>
        <span>
          <i className="nss-dot nss-dot--t" />
          {locale === "ar"
            ? `${ST.transferredTitle.ar}: ${ST.students.ar}`
            : `${ST.transferredTitle.en}: ${ST.students.en}`}
        </span>
      </div>
      <div className="nss-bars" aria-hidden="true">
        {d.months.map((m) => (
          <div
            key={m.month}
            className="nss-col"
            title={`${monthName(m.month)}: ${m.by.trial.families} / ${m.by.trial.students} / ${m.by.transferred.students}`}
          >
            <div className="nss-pair">
              {(
                [
                  ["f", m.by.trial.families],
                  ["s", m.by.trial.students],
                  ["t", m.by.transferred.students],
                ] as const
              ).map(([k, v]) => (
                <span
                  key={k}
                  className={`nss-bar nss-bar--${k}`}
                  style={{ height: `${(v / top) * 100}%` }}
                >
                  <b>{v > 0 ? number(v) : ""}</b>
                </span>
              ))}
            </div>
            <span className="nss-mlabel">{short(m.month)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
