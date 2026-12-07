import { useEffect, useRef } from 'react';
import { Inbox, X } from 'lucide-react';

export function Button({ variant = 'secondary', size, block, type = 'button', className = '', ...props }) {
  const classes = ['btn', `btn-${variant}`, size === 'sm' && 'btn-sm', block && 'btn-block', className].filter(Boolean).join(' ');
  return <button type={type} className={classes} {...props} />;
}

export function IconButton({ label, className = '', children, ...props }) {
  return (
    <button type="button" className={`icon-btn ${className}`} aria-label={label} title={label} {...props}>
      {children}
    </button>
  );
}

export function Field({ label, className = '', children }) {
  return (
    <label className={`field ${className}`}>
      <span>{label}</span>
      {children}
    </label>
  );
}

export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}

function useOverlay(onClose) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') closeRef.current?.(); };
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, []);
}

function Overlay({ title, children, onClose, kind }) {
  useOverlay(onClose);
  const Tag = kind === 'drawer' ? 'aside' : 'div';
  return (
    <div className={`backdrop${kind === 'drawer' ? ' side' : ''}`} onMouseDown={onClose} role="presentation">
      <Tag className={kind} role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => event.stopPropagation()}>
        <div className="overlay-head">
          <h2>{title}</h2>
          <IconButton label="Zamknij" onClick={onClose}><X size={18} /></IconButton>
        </div>
        <div className="overlay-body">{children}</div>
      </Tag>
    </div>
  );
}

export function Dialog(props) {
  return <Overlay kind="dialog" {...props} />;
}

export function Drawer(props) {
  return <Overlay kind="drawer" {...props} />;
}

export function BottomSheet(props) {
  return <Overlay kind="sheet" {...props} />;
}

export function EmptyState({ text, hint, icon: Icon = Inbox, action, compact }) {
  return (
    <div className={`empty${compact ? ' compact' : ''}`}>
      <span className="empty-icon"><Icon size={24} aria-hidden="true" /></span>
      <div>
        <strong style={{ color: 'var(--text)' }}>{text}</strong>
        {hint && <p className="small" style={{ marginTop: 4 }}>{hint}</p>}
      </div>
      {action}
    </div>
  );
}

export function Skeleton({ lines = 3, block }) {
  return (
    <div className="stack">
      {Array.from({ length: lines }, (_, index) => (
        <div className={`skeleton${block ? ' block' : ''}`} key={index} style={block ? undefined : { width: `${100 - (index % 3) * 18}%` }} />
      ))}
    </div>
  );
}

export function Avatar({ text, size }) {
  return <span className={`avatar${size === 'sm' ? ' sm' : ''}`} aria-hidden="true">{text}</span>;
}
