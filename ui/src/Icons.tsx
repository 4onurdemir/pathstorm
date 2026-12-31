const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={d} /></svg>
export const Plus = () => <Icon d="M10 4v12M4 10h12" />
export const Minus = () => <Icon d="M4 10h12" />
export const Home = () => <Icon d="M4.2 8.2A6.4 6.4 0 1 1 3.8 12M4 3.6v4.8h4.8" />
export const Grow = () => <Icon d="M12 3.5h4.5V8M8 16.5H3.5V12M16 4l-5 5M4 16l5-5" />
export const Shrink = () => <Icon d="M16.5 8H12V3.5M3.5 12H8v4.5M12 8l5-5M8 12l-5 5" />
export const Left = () => <Icon d="M12.5 4 6.5 10l6 6" />
export const Right = () => <Icon d="m7.5 4 6 6-6 6" />
