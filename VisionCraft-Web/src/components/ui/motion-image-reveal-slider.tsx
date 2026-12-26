import React, { useLayoutEffect, useRef, useState } from 'react';
import { animate, motion, useMotionValue, useMotionValueEvent, useReducedMotion, useTransform } from 'motion/react';
import { ChevronsLeftRightEllipsis } from 'lucide-react';

type Props = {
  src: string;
  range: HTMLInputElement;
  onChange: () => void;
  step?: number;
};

// The processed image is the studio's existing stage preview, directly under this overlay.
export function ImageRevealSlider({ src, range, onChange, step = 50 }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [half, setHalf] = useState(0);
  const x = useMotionValue(0);
  const reduced = useReducedMotion();
  const clipPath = useTransform(x, [-half || -1, half || 1], ['inset(0% 100% 0% 0%)', 'inset(0% 0% 0% 0%)']);
  const opacity = useTransform(x, value => Math.min(1, Math.max(0, (half - Math.abs(value) - 20) / 40)));
  const handle = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const container = ref.current!;
    const resize = () => setHalf(container.getBoundingClientRect().width / 2);
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();
    return () => observer.disconnect();
  }, []);

  useMotionValueEvent(x, 'change', value => {
    if (!half) return;
    range.value = String(Math.round((value / half + 1) * 50));
    handle.current?.setAttribute('aria-valuenow', range.value);
    handle.current?.setAttribute('aria-valuetext', `${range.value}%`);
    onChange();
  });

  useLayoutEffect(() => {
    const sync = () => {
      x.jump(half * (range.valueAsNumber / 50 - 1));
      onChange();
    };
    sync();
    range.addEventListener('input', sync);
    return () => { range.removeEventListener('input', sync); x.stop(); };
  }, [half, range, src, x, onChange]);

  function onKeyDown(event: React.KeyboardEvent) {
    const delta = { ArrowLeft: -step, ArrowRight: step, ArrowUp: step, ArrowDown: -step,
      PageDown: -half / 5, PageUp: half / 5, Home: -half - x.get(), End: half - x.get() }[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    const target = Math.min(half, Math.max(-half, x.get() + delta));
    if (reduced || event.key === 'Home' || event.key === 'End') x.jump(target);
    else animate(x, target, { type: 'spring', stiffness: 900, damping: 40, velocity: delta * 10 });
  }

  return <div ref={ref} className="image-reveal-container">
    <motion.img id="before" alt="原图" draggable={false} style={{ clipPath }} src={src} />
    <motion.div id="reveal-handle" ref={handle} role="slider" tabIndex={0}
      aria-label="图中对比分隔线：原图显示比例" aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={range.valueAsNumber} onKeyDown={onKeyDown}
      drag="x" dragElastic={.05} dragMomentum={false} dragConstraints={{ left: -half, right: half }} style={{ x }}>
      <motion.span id="divider" aria-hidden="true" style={{ opacity }} />
      <ChevronsLeftRightEllipsis aria-hidden="true" />
    </motion.div>
  </div>;
}

export default ImageRevealSlider;
