import { Check, TriangleAlert } from 'lucide-react';
import { headline, isProblem, problemsFirst, type Finding } from '../../replay/findings';

/** The verdict of the flight computer and every check in a few words, above the charts. */
export default function ChecksBar({ findings }: { findings: Finding[] }) {
  // The spin alone, from a log without a summary, is not a check.
  if (!findings.some(finding => finding.tone !== 'neutral')) return null;
  const worst = problemsFirst(findings).find(isProblem);
  return (
    <section
      className={`panel checks-bar${worst ? ' checks-bar--problem' : ''}`}
      aria-label="Flight computer checks in short"
    >
      <p className="checks-bar__verdict">
        {worst ? (
          <TriangleAlert className={`is-${worst.tone}`} size={18} aria-hidden="true" />
        ) : (
          <Check className="is-success" size={18} aria-hidden="true" />
        )}
        <strong>{worst ? headline(worst) : 'No problems found'}</strong>
        {worst && <span>{worst.explanation}</span>}
      </p>
      <dl>
        {findings
          .filter(finding => finding !== worst && finding.label !== 'Rocket')
          .map(finding => (
            <div key={finding.label}>
              <dt>{finding.short ?? finding.label}</dt>
              <dd className={isProblem(finding) ? `is-${finding.tone}` : undefined}>{finding.value}</dd>
            </div>
          ))}
      </dl>
    </section>
  );
}
