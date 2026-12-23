import { useEffect, useState, type FormEvent } from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';

interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (nextPage: number) => void;
  className?: string;
}

export function Pagination({ page, pageSize, total, onPageChange, className = '' }: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const [inputValue, setInputValue] = useState(String(safePage));

  useEffect(() => {
    setInputValue(String(safePage));
  }, [safePage]);

  if (total <= 0) return null;

  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(total, safePage * pageSize);

  const commit = (raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) {
      setInputValue(String(safePage));
      return;
    }
    const clamped = Math.min(Math.max(1, parsed), totalPages);
    setInputValue(String(clamped));
    if (clamped !== safePage) onPageChange(clamped);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    commit(inputValue);
  };

  const btnCls =
    'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 transition hover:border-amber-500 hover:text-amber-600 disabled:cursor-not-allowed disabled:opacity-35 dark:border-slate-700 dark:bg-[#0d1117] dark:text-slate-200 dark:hover:border-amber-500 dark:hover:text-amber-400';

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs dark:border-slate-800 ${className}`}
    >
      <span className="font-mono text-slate-500 dark:text-slate-400">
        {start}–{end} de {total}
      </span>

      {totalPages > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onPageChange(1)}
            disabled={safePage <= 1}
            className={btnCls}
            title="Primeira página"
            aria-label="Primeira página"
          >
            <ChevronsLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onPageChange(safePage - 1)}
            disabled={safePage <= 1}
            className={btnCls}
            title="Página anterior"
            aria-label="Página anterior"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <form onSubmit={handleSubmit} className="flex items-center gap-1.5 px-1">
            <span className="text-slate-500 dark:text-slate-400">Pág.</span>
            <input
              type="number"
              min={1}
              max={totalPages}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onBlur={() => commit(inputValue)}
              aria-label="Ir para página"
              className="h-8 w-16 rounded-lg border border-slate-300 bg-white px-2 text-center font-mono text-xs text-slate-900 outline-none focus:border-amber-500 dark:border-slate-700 dark:bg-[#0d1117] dark:text-slate-100"
            />
            <span className="font-mono text-slate-500 dark:text-slate-400">de {totalPages}</span>
          </form>

          <button
            type="button"
            onClick={() => onPageChange(safePage + 1)}
            disabled={safePage >= totalPages}
            className={btnCls}
            title="Próxima página"
            aria-label="Próxima página"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onPageChange(totalPages)}
            disabled={safePage >= totalPages}
            className={btnCls}
            title="Última página"
            aria-label="Última página"
          >
            <ChevronsRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
