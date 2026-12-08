import React from 'react';

export function PageHeading({ eyebrow, title, description, actions, children }) {
  return <section className="xui-page-heading">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <p className="xui-eyebrow">{eyebrow}</p>
        <h2 className="mt-1.5 text-xl font-semibold tracking-tight text-white sm:text-2xl">{title}</h2>
        {description && <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-slate-400">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
    {children}
  </section>;
}

export function SummaryStrip({ items }) {
  return <dl className="xui-summary-strip">{items.map(({ label, value, tone }) =>
    <div key={label}><dt>{label}</dt><dd className={tone === 'success' ? 'text-emerald-300' : 'text-slate-100'}>{value}</dd></div>
  )}</dl>;
}
