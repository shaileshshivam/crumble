/* eslint-disable react-refresh/only-export-components -- static SVG icon components built by a small factory */
import { useId, type SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Icon({ size = 14, children, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const CopyIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M9 9h11v11H9Z M5 15H4V4h11v1" />
  </Icon>
);

export const CheckIcon = (props: IconProps) => (
  <Icon strokeWidth={2.4} {...props}>
    <path d="M5 12.5l4.5 4.5L19 7" />
  </Icon>
);

export const ChevronIcon = (props: IconProps) => (
  <Icon strokeWidth={2.2} {...props}>
    <path d="M9 6l6 6-6 6" />
  </Icon>
);

export const MoreIcon = (props: IconProps) => (
  <Icon {...props} fill="currentColor" stroke="none">
    <circle cx="5" cy="12" r="1.6" />
    <circle cx="12" cy="12" r="1.6" />
    <circle cx="19" cy="12" r="1.6" />
  </Icon>
);

export const ClockIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M20 12a8 8 0 1 1-16 0a8 8 0 1 1 16 0Z M12 8v4l2.5 2.5" />
  </Icon>
);

export const ShieldIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6Z" />
  </Icon>
);

// ── Panel icons ──────────────────────────────────────────────

const path = (d: string) => {
  const PathIcon = (props: IconProps) => (
    <Icon {...props}>
      <path d={d} />
    </Icon>
  );
  return PathIcon;
};

export const KindIcons = {
  auth: path(
    'M10.5 15.5a3.5 3.5 0 1 1-7 0a3.5 3.5 0 1 1 7 0Z M9.5 13l9.5-9.5 M16 6.5l2.5 2.5 M13.5 9l2 2'
  ),
  pref: path('M4 7h9 M17 7h3 M4 17h3 M11 17h9 M15 5v4 M9 15v4'),
  analytics: path('M5 20v-8 M12 20V5 M19 20v-5'),
  embed: path('M4 5h16v14H4Z M4 9h16 M8 13h5'),
  device: path('M8 8h8v8H8Z M10 4v4 M14 4v4 M10 16v4 M14 16v4 M4 10h4 M4 14h4 M16 10h4 M16 14h4'),
  generic: path(
    'M12 3a9 9 0 1 0 9 9 3.5 3.5 0 0 1-4-3.5A3.5 3.5 0 0 1 13.5 4 9 9 0 0 0 12 3Z M9 10h.01 M14 15h.01 M9 15.5h.01'
  ),
  storage: path(
    'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3Z M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6 M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3'
  )
};

export const SearchIcon = path('M18 11a7 7 0 1 1-14 0a7 7 0 1 1 14 0Z M20 20l-3.5-3.5');
export const EyeIcon = path(
  'M2 12c1.5-3.5 5.5-7 10-7s8.5 3.5 10 7c-1.5 3.5-5.5 7-10 7S3.5 15.5 2 12Z M15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0Z'
);
export const EyeOffIcon = path(
  'M3 3l18 18 M10.6 10.6a2 2 0 0 0 2.8 2.8 M9.9 5.1A10 10 0 0 1 12 5c4.5 0 8.5 3.5 10 7a13 13 0 0 1-3 4.2 M6.6 6.6C4.4 8 2.8 10 2 12c1.5 3.5 5.5 7 10 7a10 10 0 0 0 4.4-1'
);
export const PlusIcon = path('M12 5v14M5 12h14');
export const BackIcon = path('M15 18l-6-6 6-6');
export const CloseIcon = path('M6 6l12 12M18 6L6 18');
export const PinIcon = path('M15 3l6 6-3 1-4 4 1 5-2 2-4-4-5 5-1-1 5-5-4-4 2-2 5 1 4-4z');
export const TrashIcon = path(
  'M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3'
);
export const OkIcon = path('M20 12a8 8 0 1 1-16 0a8 8 0 1 1 16 0Z M8.5 12.5l2.5 2.5 4.5-5');
export const WarnIcon = path('M12 4l9 16H3Z M12 10v4 M12 17.2v.1');
export const LockIcon = path('M6 11h12v9H6Z M8.5 11V8a3.5 3.5 0 0 1 7 0v3');
export const RefreshIcon = path(
  'M20 11a8 8 0 0 0-14.8-4M4 4v4h4 M4 13a8 8 0 0 0 14.8 4M20 20v-4h-4'
);
export const SunIcon = path(
  'M16 12a4 4 0 1 1-8 0a4 4 0 1 1 8 0Z M12 2v2 M12 20v2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M2 12h2 M20 12h2 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4'
);
export const GlobeIcon = path(
  'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z M3.5 12h17 M12 3c2.4 2.5 3.6 5.5 3.6 9s-1.2 6.5-3.6 9c-2.4-2.5-3.6-5.5-3.6-9s1.2-6.5 3.6-9Z'
);
export const GroupIcon = path('M3 7.5h6.5l2 2H21V19H3Z M3 7.5V5h6');
export const SortIcon = path('M7 4v16 M3.5 16.5 7 20l3.5-3.5 M13 6h8 M13 12h6 M13 18h4');
export const TableIcon = path('M4 5h16v14H4Z M4 10h16 M4 14.5h16 M10 10v9');
export const ArchiveIcon = path('M3.5 5h17v4h-17Z M5 9v10h14V9 M10 13h4');
export const DocIcon = path('M6 3h8l4 4v14H6Z M14 3v4h4 M9 12h6 M9 16h6');
export const MoonIcon = path('M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z');

export function BrandMark({ size = 22 }: { size?: number }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--g-brand-from)" />
          <stop offset="1" stopColor="var(--g-brand-to)" />
        </linearGradient>
      </defs>
      <path
        d="M12 2a10 10 0 1 0 9.6 12.8A4 4 0 0 1 17 9.5 4 4 0 0 1 14.3 2.3 10 10 0 0 0 12 2Z"
        fill={`url(#${id})`}
      />
      <circle cx="8.5" cy="9" r="1.4" fill="var(--g-bg)" />
      <circle cx="13" cy="14.5" r="1.4" fill="var(--g-bg)" />
      <circle cx="7.5" cy="15" r="1" fill="var(--g-bg)" />
    </svg>
  );
}
