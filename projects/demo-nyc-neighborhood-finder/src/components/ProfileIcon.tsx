type Props = { profile: string; size?: number }

export default function ProfileIcon({ profile, size = 18 }: Props) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true
  }

  if (profile === 'mapbox/cycling') {
    return (
      <svg {...common}>
        <circle cx="5.5" cy="17.5" r="3.5" />
        <circle cx="18.5" cy="17.5" r="3.5" />
        <path d="M5.5 17.5 9 10h6.5l3 7.5" />
        <path d="M9 10l3 7.5 3.5-7.5" />
        <path d="M9 10V6.5M7.5 6.5h3" />
        <path d="M15.5 10l-1-3.5H17" />
      </svg>
    )
  }

  if (profile === 'mapbox/walking') {
    return (
      <svg {...common}>
        <circle cx="13" cy="4" r="2" />
        <path d="M12.5 7l-2 6 3 3 1 5" />
        <path d="M10.5 13l-2 3.5L7 21" />
        <path d="M12.5 7L9 9.5l-1 3" />
        <path d="M12.5 7l2.5 3.5 3 1" />
      </svg>
    )
  }

  // driving / driving-traffic
  return (
    <svg {...common}>
      <path d="M5 17H4a1 1 0 0 1-1-1v-3l2-5h14l2 5v3a1 1 0 0 1-1 1h-1" />
      <path d="M9 17h6" />
      <path d="M3 13h18" />
      <circle cx="7" cy="17" r="2" />
      <circle cx="17" cy="17" r="2" />
    </svg>
  )
}