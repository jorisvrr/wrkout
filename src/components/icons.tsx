import type { ReactNode, SVGProps } from 'react'
type P = { size?: number; strokeWidth?: number }
const I = ({ children, size = 24, ...p }: SVGProps<SVGSVGElement> & { size?: number; children: ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden {...p}>{children}</svg>
)
const F = (p: SVGProps<SVGSVGElement> & { size?: number; children: ReactNode }) => <I {...p} fill="currentColor" stroke="none" />

/* Tabs: filled, as in an iOS tab bar */
export const Bars = (p: P) => <F {...p}><rect x="2.6" y="14" width="3.9" height="6.5" rx="1.3" /><rect x="7.6" y="10.6" width="3.9" height="9.9" rx="1.3" /><rect x="12.6" y="7" width="3.9" height="13.5" rx="1.3" /><rect x="17.6" y="3.5" width="3.9" height="17" rx="1.3" /></F>
export const CalendarFill = (p: P) => <F {...p}><path fillRule="evenodd" d="M7 2.6a1 1 0 0 1 1 1V4.5h8v-.9a1 1 0 1 1 2 0v.95A3.6 3.6 0 0 1 21 8.1v9.3a3.6 3.6 0 0 1-3.6 3.6H6.6A3.6 3.6 0 0 1 3 17.4V8.1a3.6 3.6 0 0 1 3-3.55V3.6a1 1 0 0 1 1-1ZM4.9 10v7.3c0 1 .8 1.8 1.8 1.8h10.6c1 0 1.8-.8 1.8-1.8V10H4.9Zm2.3 2h2.2v2.1H7.2V12Zm3.7 0h2.2v2.1h-2.2V12Zm3.7 0h2.2v2.1h-2.2V12Zm-7.4 3.3h2.2v2.1H7.2v-2.1Zm3.7 0h2.2v2.1h-2.2v-2.1Z" /></F>
export const Dumbbell = (p: P) => <F {...p}><rect x="5" y="5.6" width="3.7" height="12.8" rx="1.5" /><rect x="15.3" y="5.6" width="3.7" height="12.8" rx="1.5" /><rect x="1.9" y="8.4" width="2.4" height="7.2" rx="1.1" /><rect x="19.7" y="8.4" width="2.4" height="7.2" rx="1.1" /><rect x="8" y="10.9" width="8" height="2.2" /></F>
export const Gear = (p: P) => <I {...p} strokeLinecap="butt"><circle cx="12" cy="12" r="5.4" strokeWidth={3.6} /><circle cx="12" cy="12" r="8.7" strokeWidth={2.6} strokeDasharray="3.5 3.333" strokeDashoffset="1.75" /></I>

/* Controls */
export const Plus = (p: P) => <I strokeWidth={2.4} {...p}><path d="M12 5v14M5 12h14" /></I>
export const Minus = (p: P) => <I strokeWidth={2.4} {...p}><path d="M5 12h14" /></I>
export const Back = (p: P) => <I strokeWidth={2.4} {...p}><path d="M14.8 5 8 12l6.8 7" /></I>
export const Next = (p: P) => <I strokeWidth={2.4} {...p}><path d="M9.2 5 16 12l-6.8 7" /></I>
export const Close = (p: P) => <I strokeWidth={2.4} {...p}><path d="m6.5 6.5 11 11M17.5 6.5l-11 11" /></I>
export const Check = (p: P) => <I strokeWidth={2.6} {...p}><path d="m5 12.8 4.6 4.7L19 7" /></I>
export const Up = (p: P) => <I {...p}><path d="M12 19V5M6 11l6-6 6 6" /></I>
export const Down = (p: P) => <I {...p}><path d="M12 5v14M6 13l6 6 6-6" /></I>
export const More = (p: P) => <F {...p}><circle cx="5" cy="12" r="1.9" /><circle cx="12" cy="12" r="1.9" /><circle cx="19" cy="12" r="1.9" /></F>
export const Search = (p: P) => <I {...p}><circle cx="10.8" cy="10.8" r="6.3" /><path d="m15.6 15.6 4.4 4.4" /></I>
export const Pencil = (p: P) => <I {...p}><path d="M4.5 19.5l1-4L16.2 4.8a1.9 1.9 0 0 1 2.7 0l.3.3a1.9 1.9 0 0 1 0 2.7L8.5 18.5l-4 1Z" /></I>
export const Trash = (p: P) => <I {...p}><path d="M4.5 6.5h15M9.5 6V4.5h5V6M6.5 6.5l.8 12a1.6 1.6 0 0 0 1.6 1.5h6.2a1.6 1.6 0 0 0 1.6-1.5l.8-12M10.2 10.5v5.5M13.8 10.5v5.5" /></I>
export const Sync = (p: P) => <I {...p}><path d="M19.8 11a8 8 0 0 0-14-4.2L4 8.8M4 4.5v4.3h4.3M4.2 13a8 8 0 0 0 14 4.2l1.8-2M20 19.5v-4.3h-4.3" /></I>
export const Unlinked = (p: P) => <I {...p}><path d="M19.8 11a8 8 0 0 0-11-6.3M4.2 13a8 8 0 0 0 11 6.3M4 4l16 16" /></I>
export const Repeat = (p: P) => <I {...p}><path d="M4.500 11.500V10a3.500 3.500 0 0 1 3.500-3.500h11M16 3.300l3.200 3.200L16 9.700M19.500 12.500V14a3.500 3.500 0 0 1-3.500 3.500H5M8 20.700l-3.200-3.200L8 14.300" /></I>
export const Pause = (p: P) => <I strokeWidth={2.6} {...p}><path d="M8.500 5.500v13M15.500 5.500v13" /></I>
export const Play = (p: P) => <F {...p}><path d="M8 4.800c0-.9 1-1.400 1.700-1l9.600 7.200c.6.500.6 1.500 0 2l-9.600 7.200c-.7.400-1.700-.1-1.700-1Z" /></F>
export const Note = (p: P) => <I {...p}><path d="M5 6.500h14M5 12h14M5 17.500h8" /></I>
export const Warning = (p: P) => <I {...p}><path d="M12 4.2 3.2 19.3h17.6L12 4.2ZM12 10v4.2M12 16.9v.1" /></I>

/* Content */
export const Flame = (p: P) => <F {...p}><path d="M12.6 2.2c.5 3-1 4.6-2.6 6.4-1 1.1-1.6 2-1.8 3-.7-.5-1.1-1.2-1.3-2.1C5.3 11 4.6 12.800 4.600 14.600 4.600 18.700 7.900 21.800 12 21.800s7.400-3.100 7.400-7.200c0-5.200-3.900-9-6.800-12.400Zm-.5 17.400c-1.900 0-3.200-1.300-3.200-3 0-1.900 1.500-2.900 2.500-4.500 1.900 1.500 3.900 2.700 3.900 4.600 0 1.700-1.400 2.900-3.200 2.900Z" /></F>
export const Drop = (p: P) => <F {...p}><path d="M12 2.500c3.200 3.700 6.600 7.800 6.600 12a6.600 6.600 0 0 1-13.200 0c0-4.200 3.400-8.300 6.600-12Z" /></F>
export const Moon = (p: P) => <F {...p}><path d="M20.300 14.700A8.700 8.700 0 0 1 9.300 3.700a8.700 8.700 0 1 0 11 11Z" /></F>
export const Bolt = (p: P) => <F {...p}><path d="M13.600 2.300 5 13.400c-.4.500 0 1.200.6 1.200h5l-1.300 6.700c-.1.700.7 1.100 1.200.5L19 10.700c.4-.5.1-1.200-.6-1.200h-5l1.400-6.700c.1-.700-.700-1.100-1.200-.5Z" /></F>
export const Heart = (p: P) => <F {...p}><path d="M12 20.500C7 16.900 3 13.500 3 9.200 3 6.300 5.200 4.200 7.800 4.200c1.700 0 3.200.9 4.200 2.300 1-1.400 2.500-2.300 4.200-2.300C18.800 4.200 21 6.300 21 9.200c0 4.300-4 7.700-9 11.300Z" /></F>
export const Steps = (p: P) => <F {...p}><path d="M8.200 3.300c1.900 0 2.900 2 2.900 4.500 0 1.700-.6 2.800-.9 4.200H5.900C5.500 10.500 5 9.500 5 7.700c0-2.500 1.300-4.400 3.200-4.400ZM6.200 13.600h3.900c0 1.700-.6 2.900-1.900 2.900s-2-1.200-2-2.900ZM15.800 7.500c1.900 0 3.200 1.900 3.200 4.400 0 1.800-.5 2.800-.9 4.300h-4.300c-.3-1.400-.9-2.500-.9-4.200 0-2.500 1-4.500 2.900-4.500ZM13.900 17.800h3.900c0 1.700-.7 2.900-2 2.900s-1.900-1.200-1.900-2.900Z" /></F>
export const Stopwatch = (p: P) => <I {...p}><circle cx="12" cy="13.500" r="7" /><path d="M12 9.800v3.700l2.300 1.500M9.800 3h4.400M12 3v3.300" /></I>
export const Trophy = (p: P) => <I {...p}><path d="M7.500 4h9v5.500a4.500 4.500 0 0 1-9 0V4ZM7.500 5.500H4.300c0 3 1.200 4.800 3.400 5M16.500 5.500h3.200c0 3-1.200 4.800-3.400 5M12 14v3.500M8.500 20h7M9.800 17.500h4.400" /></I>
export const Clock = (p: P) => <I {...p}><circle cx="12" cy="12" r="8" /><path d="M12 7.500V12l3 2" /></I>
export const Lock = (p: P) => <I {...p}><rect x="5.500" y="10.500" width="13" height="9.500" rx="2.500" /><path d="M8.300 10.500V8a3.700 3.700 0 0 1 7.400 0v2.500" /></I>
export const Globe = (p: P) => <I {...p}><circle cx="12" cy="12" r="8" /><path d="M4 12h16M12 4c2.200 2.300 3.200 5 3.200 8s-1 5.700-3.200 8c-2.200-2.300-3.200-5-3.200-8s1-5.700 3.200-8Z" /></I>
export const Share = (p: P) => <I {...p}><path d="M12 14.500V3.500M8.200 7 12 3.300 15.800 7M7.500 10.500H6.300A1.800 1.800 0 0 0 4.500 12.300v6.400a1.800 1.800 0 0 0 1.800 1.800h11.400a1.800 1.800 0 0 0 1.800-1.800v-6.400a1.800 1.800 0 0 0-1.800-1.800h-1.200" /></I>
export const Tag = (p: P) => <I {...p}><path d="M4 5.500v5.700c0 .5.200 1 .6 1.400l7.200 7.200c.8.800 2 .8 2.800 0l5.200-5.200c.8-.8.800-2 0-2.800l-7.200-7.200c-.4-.4-.9-.6-1.400-.6H5.500C4.700 4 4 4.700 4 5.500Z" /><circle cx="8.300" cy="8.300" r=".7" fill="currentColor" /></I>
export const Pulse = (p: P) => <I {...p}><path d="M3 12.500h4l2.300-6.500 4.200 12 2.500-5.500h5" /></I>
export const Book = (p: P) => <I {...p}><path d="M5 5.300A2.300 2.300 0 0 1 7.300 3H19v14.500H7.300A2.300 2.300 0 0 0 5 19.800V5.300ZM5 19.800A2.200 2.200 0 0 0 7.200 21H19v-3.500" /></I>
