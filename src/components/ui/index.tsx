import type { ButtonHTMLAttributes, ReactNode } from 'react';
import HelpLink from '../../help/HelpLink';

export function Panel({
  children,
  className = '',
  as: Tag = 'section',
}: {
  children: ReactNode;
  className?: string;
  as?: 'section' | 'article' | 'div';
}) {
  return <Tag className={`panel ${className}`.trim()}>{children}</Tag>;
}

export function Button({
  variant = 'primary',
  size = 'medium',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'small' | 'medium' | 'icon';
}) {
  return <button className={`button button--${variant} button--${size} ${className}`.trim()} {...props} />;
}

export function StatusIndicator({
  status,
  label,
  pulse = false,
}: {
  status: 'healthy' | 'warning' | 'critical' | 'unknown' | 'connected';
  label?: string;
  pulse?: boolean;
}) {
  return (
    <span className={`status-indicator status-indicator--${status}`}>
      <span className={`status-dot${pulse ? ' status-dot--pulse' : ''}`} aria-hidden="true" />
      {label ?? status}
    </span>
  );
}

export function Metric({
  label,
  value,
  unit,
  className = '',
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  className?: string;
}) {
  return (
    <div className={`metric ${className}`.trim()}>
      <span className="metric__label">{label}</span>
      <strong className="metric__value">
        {value}
        {unit && <small>{unit}</small>}
      </strong>
    </div>
  );
}

export function SectionHeader({
  title,
  meta,
  description,
  action,
  help,
}: {
  title: string;
  /** A few words about the page, on the line of the title. */
  meta?: string;
  description?: string;
  action?: ReactNode;
  help?: string;
}) {
  return (
    <div className="section-header">
      <div>
        <div className="section-header__title">
          <h1>{title}</h1>
          {help && <HelpLink href={help} label={`Help: ${title}`} />}
          {meta && <span className="section-header__meta">{meta}</span>}
        </div>
        {description && <p className="section-header__description">{description}</p>}
      </div>
      {action && <div className="section-header__action">{action}</div>}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      {icon && (
        <div className="empty-state__icon" aria-hidden="true">
          {icon}
        </div>
      )}
      <h2>{title}</h2>
      {children && <div className="empty-state__copy">{children}</div>}
      {action && <div className="empty-state__action">{action}</div>}
    </div>
  );
}

export function ErrorBox({ children }: { children: ReactNode }) {
  return (
    <div className="error-box" role="alert">
      {children}
    </div>
  );
}

export function Unknown({ value, suffix = '' }: { value: ReactNode; suffix?: string }) {
  return value == null || value === '' ? (
    <span className="unknown">Unknown</span>
  ) : (
    <>
      {value}
      {suffix}
    </>
  );
}
