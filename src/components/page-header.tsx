import type { ReactNode } from "react";

/** Sobretítulo (laranja), título em Fraunces e descrição. */
export function PageTitle({
  title,
  description,
  eyebrow,
}: {
  title: ReactNode;
  description?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="min-w-0">
      {eyebrow && (
        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-ink">
          {eyebrow}
        </div>
      )}
      <h1 className="font-display text-[1.85rem] font-semibold leading-[1.1] tracking-tight md:text-[2.1rem]">
        {title}
      </h1>
      {description && <div className="mt-1.5 max-w-2xl text-sm text-muted-foreground">{description}</div>}
    </div>
  );
}

/** Cabeçalho de página padronizado: título (ver PageTitle) e ações à direita. */
export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <PageTitle title={title} description={description} eyebrow={eyebrow} />
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
