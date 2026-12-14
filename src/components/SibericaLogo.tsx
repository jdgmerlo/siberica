interface SibericaLogoMarkProps {
  size?: number;
  className?: string;
}

const SIZE_CLASS_MAP: Record<number, string> = {
  24: 'w-6 h-6 rounded-lg',
  28: 'w-7 h-7 rounded-lg',
  32: 'w-8 h-8 rounded-xl',
  34: 'w-9 h-9 rounded-xl',
  36: 'w-9 h-9 rounded-xl',
  40: 'w-10 h-10 rounded-xl',
};

export function SibericaLogoMark({ size = 34, className = '' }: SibericaLogoMarkProps) {
  const sizeClass = SIZE_CLASS_MAP[size] || 'w-9 h-9 rounded-xl';
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden bg-white shadow-sm ring-1 ring-slate-200/80 ${sizeClass} ${className}`.trim()}
    >
      <img
        src="/assets/aistudio/SIBERICA_43c317a5.png"
        alt="SIBERICA"
        referrerPolicy="no-referrer"
        className="h-full w-full scale-[1.32] object-contain"
      />
    </span>
  );
}

interface SibericaLogoProps {
  variant?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg';
  moduleLabel?: string;
  subtitle?: string;
  className?: string;
}

export function SibericaLogo({
  variant = 'dark',
  size = 'md',
  moduleLabel,
  subtitle,
  className = '',
}: SibericaLogoProps) {
  const markSize = size === 'sm' ? 28 : size === 'lg' ? 40 : 34;
  const wordmarkClass =
    size === 'sm' ? 'text-base' : size === 'lg' ? 'text-xl' : 'text-lg';
  const isDark = variant === 'dark';

  return (
    <span className={`inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 ${className}`.trim()}>
      <SibericaLogoMark size={markSize} />
      <span className="inline-flex flex-col leading-none">
        <span
          className={`font-display font-extrabold tracking-tight ${wordmarkClass} ${
            isDark ? 'text-white' : 'text-[#061B36]'
          }`}
        >
          SIBERI
          <span className={isDark ? 'text-sky-400' : 'text-[#0066E6]'}>CA</span>
          {moduleLabel ? (
            <span
              className={`ml-1.5 text-xs font-semibold ${
                isDark ? 'text-slate-300' : 'text-slate-600'
              }`}
            >
              {moduleLabel}
            </span>
          ) : null}
        </span>
        {subtitle ? (
          <span
            className={`mt-0.5 text-[10px] font-medium ${
              isDark ? 'text-slate-400' : 'text-slate-500'
            }`}
          >
            {subtitle}
          </span>
        ) : null}
      </span>
    </span>
  );
}
