import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';

interface SieveRowVisualizerProps {
  sieveSize: number | 'pan';
  weightRetained: number | null;
  totalSampleWeight: number | null;
  isCoarse: boolean;
  rowIndex: number;
  totalRows: number;
}

export default function SieveRowVisualizer({
  sieveSize,
  weightRetained,
  totalSampleWeight,
  isCoarse,
  rowIndex,
  totalRows
}: SieveRowVisualizerProps) {
  const [isShaking, setIsShaking] = useState(false);
  const [spillParticles, setSpillParticles] = useState<{ id: number; left: number; delay: number; size: number }[]>([]);
  const numericWeight = weightRetained ?? 0;
  const numericTotal = totalSampleWeight ?? 0;
  const prevWeight = useRef(numericWeight);

  const isFirst = rowIndex === 0;
  const isLast = rowIndex === totalRows - 1;
  const isPan = sieveSize === 'pan';

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (numericWeight !== prevWeight.current) {
      if (!prefersReducedMotion && !isShaking && numericWeight > prevWeight.current) {
        setIsShaking(true);
        const newParticles = Array.from({ length: 12 }).map((_, i) => ({
          id: Date.now() + i,
          left: 20 + Math.random() * 60,
          delay: Math.random() * 300,
          size: isCoarse ? 2.5 + Math.random() * 4 : 1.2 + Math.random() * 2,
        }));
        setSpillParticles(newParticles);

        setTimeout(() => setIsShaking(false), 605);
        setTimeout(() => setSpillParticles([]), 1500);
      }
      prevWeight.current = numericWeight;
    }
  }, [numericWeight, isCoarse, isShaking]);

  // Texture coordinates & size of the heap
  const weightPercent = numericTotal > 0 ? (numericWeight / numericTotal) : 0;
  const heapScale = Math.min(1.0, 0.15 + (weightPercent * 1.5));
  const hasMaterial = numericWeight > 0;

  // Sieve mesh spacing (finer grid down the stack)
  const getMeshAperture = (size: number | 'pan'): number => {
    if (size === 'pan') return 0;
    if (size >= 40) return 14;
    if (size >= 20) return 10;
    if (size >= 10) return 7;
    if (size >= 4.75) return 5;
    if (size >= 2.36) return 3.8;
    if (size >= 1.18) return 2.6;
    if (size >= 0.6) return 1.8;
    if (size >= 0.3) return 1.2;
    return 0.8;
  };

  const meshSpacing = getMeshAperture(sieveSize);

  // Material Palette (Realistic lab colors)
  // Sand/Fine Aggregate: Amber/Golden sands
  // Coarse/Stone Aggregate: Grey Granite slate
  const materialBase = isCoarse ? '#707780' : '#d2a24c';
  const particleColor = isCoarse ? '#a1a8b5' : '#eec47d';
  const shadowColor = isCoarse ? '#22262d' : '#573f15';

  return (
    <div className="relative w-full h-[75px] flex items-center justify-center select-none" style={{ perspective: '400px' }}>
      
      {/* BACKGROUND STRUCTURE (Chrome Columns & Support Rails of the automatic Shaker Machine) */}
      {/* Flanking Side Rods */}
      <div 
        className="absolute left-[16px] top-0 bottom-0 w-2 z-0 opacity-90 shadow-lg"
        style={{
          background: 'linear-gradient(90deg, #1e293b 0%, #334155 20%, #cbd5e1 45%, #ffffff 55%, #64748b 80%, #0f172a 100%)',
          boxShadow: 'inset -1px 0 2px rgba(0,0,0,0.4), 1px 0 3px rgba(0,0,0,0.3)',
        }}
      />
      <div 
        className="absolute right-[16px] top-0 bottom-0 w-2 z-0 opacity-90 shadow-lg"
        style={{
          background: 'linear-gradient(90deg, #1e293b 0%, #334155 20%, #cbd5e1 45%, #ffffff 55%, #64748b 80%, #0f172a 100%)',
          boxShadow: 'inset -1px 0 2px rgba(0,0,0,0.4), 1px 0 3px rgba(0,0,0,0.3)',
        }}
      />

      {/* Laser Alignment Ticks on Chrome Columns */}
      <div className="absolute left-[14px] top-1/2 -translate-y-1/2 flex flex-col gap-1.5 opacity-40">
        <div className="w-1.5 h-[1px] bg-slate-300" />
        <div className="w-1 h-[1px] bg-slate-300" />
        <div className="w-1.5 h-[1px] bg-slate-300" />
      </div>
      <div className="absolute right-[14px] top-1/2 -translate-y-1/2 flex flex-col gap-1.5 opacity-40 font-mono text-[6px] text-slate-400">
        <div className="w-1.5 h-[1px] bg-slate-300" />
        <div className="w-1 h-[1px] bg-slate-300" />
        <div className="w-1.5 h-[1px] bg-slate-300" />
      </div>

      {/* TOP HOPPER DEPLOYER ATTACHED TO THE FIRST SIEVE */}
      {isFirst && (
        <div className="absolute -top-11 left-12 right-12 h-10 z-30 pointer-events-none flex flex-col items-center">
          {/* Funnel Hopper Metal */}
          <div 
            className="w-20 h-7 rounded-b-xl border-x-2 border-b-2 border-[#475569] shadow-[0_4px_8px_rgba(0,0,0,0.6)]"
            style={{
              background: 'linear-gradient(180deg, #1e293b 0%, #475569 50%, #94a3b8 100%)',
            }}
          />
          {/* Animated Pour Tube */}
          <div className="w-3 h-3 bg-[#1e293b] border-x border-[#475569] relative overflow-hidden">
            <div className="absolute inset-0 bg-amber-500/40 animate-[pour-grains_0.8s_linear_infinite]" />
          </div>
        </div>
      )}

      {/* THE 3D SIEVE CYLINDER */}
      <div 
        className={clsx(
          "relative w-[88px] h-[88px] flex items-center justify-center transition-all duration-300 z-10",
          isShaking && "animate-sieve-shake"
        )}
        style={{ transformStyle: 'preserve-3d' }}
      >
        {/* Shadow cast on the row background */}
        <div className="absolute w-[80px] h-[25px] bg-[#000]/60 rounded-full blur-[4px] translate-y-8 z-[-1]" />

        {/* Outer Cylinder Ring (Heavy-duty polished industrial metal) */}
        <div 
          className={clsx(
            "w-[84px] h-[84px] rounded-full absolute transition-all duration-300",
            isPan 
              ? "border-[5px] border-[#475569] shadow-[0_6px_0_#1e293b,0_10px_15px_rgba(0,0,0,0.8)]"
              : "border-[5px] border-[#5e6c80] shadow-[0_6px_0_#2b3541,0_10px_15px_rgba(0,0,0,0.8)]"
          )}
          style={{
            transform: 'rotateX(68deg)',
            background: 'linear-gradient(135deg, #1a202c 0%, #334155 25%, #475569 45%, #1e293b 80%, #0f172a 100%)',
            boxShadow: 'inset 0 3px 6px rgba(255,255,255,0.2), inset 0 -3px 6px rgba(0,0,0,0.6), 0 5px 0 #1e293b',
          }}
        >
          {/* Outer Reflection Ring (Highly polished finish) */}
          <div className="absolute inset-0.5 rounded-full border border-white/20 opacity-40 pointer-events-none" />

          {/* Sieve Mesh Background/Tray */}
          {!isPan ? (
            <div 
              className="absolute inset-[3px] rounded-full overflow-hidden"
              style={{
                background: '#141820',
                boxShadow: 'inset 0 4px 6px rgba(0,0,0,0.8)',
              }}
            >
              {/* SVG Grid with dynamic sieve sizing */}
              <svg width="100%" height="100%" className="opacity-60">
                <defs>
                  <pattern id={`mesh-row-${sieveSize}`} width={meshSpacing} height={meshSpacing} patternUnits="userSpaceOnUse">
                    <path d={`M ${meshSpacing} 0 L 0 0 0 ${meshSpacing}`} fill="none" stroke="#f1f5f9" strokeWidth="0.45" />
                  </pattern>
                </defs>
                <rect width="100%" height="100%" fill={`url(#mesh-row-${sieveSize})`} />
              </svg>
              {/* Radial occlusion shadow at the inner ring wall */}
              <div className="absolute inset-0 rounded-full shadow-[inset_0_0_12px_rgba(0,0,0,0.95)] pointer-events-none" />
            </div>
          ) : (
            /* PAN - Heavy duty solid brass/steel tray bottom */
            <div 
              className="absolute inset-[3px] rounded-full overflow-hidden" 
              style={{ 
                background: 'linear-gradient(180deg, #1e293b 0%, #0f172a 100%)',
                boxShadow: 'inset 0 5px 8px rgba(0,0,0,0.9)',
              }}
            >
              <div className="absolute inset-0 opacity-20 bg-[radial-gradient(#94a3b8_1px,transparent_1px)] [background-size:6px_6px]" />
              <div className="absolute inset-0 rounded-full shadow-[inset_0_0_16px_rgba(0,0,0,0.95)] pointer-events-none" />
            </div>
          )}

          {/* HIGHLY-ENGINEERED COMPOSITE AGGREGATE MOUND */}
          {hasMaterial && (
            <div 
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-all duration-500 ease-out z-20"
              style={{
                width: `${74 * heapScale}px`,
                height: `${74 * heapScale}px`,
                // Simulate a highly styled, textured aggregate pile using layers of gradients
                background: `
                  radial-gradient(ellipse at 40% 35%, ${particleColor} 0%, rgba(255,255,255,0.4) 6%, transparent 22%),
                  radial-gradient(circle at center, ${materialBase} 0%, ${materialBase} 30%, ${shadowColor} 80%, rgba(0,0,0,0.85) 100%)
                `,
                boxShadow: '0 4px 8px rgba(0,0,0,0.5), inset 0 2px 4px rgba(255,255,255,0.2)',
              }}
            >
              {/* Grain / Granite texture layer */}
              <svg width="100%" height="100%" className="absolute inset-0 rounded-full opacity-70 mix-blend-overlay">
                <defs>
                  <pattern id={`speckle-${sieveSize}`} width={isCoarse ? "6" : "3"} height={isCoarse ? "6" : "3"} patternUnits="userSpaceOnUse">
                    {isCoarse ? (
                      /* Coarse Gravel stones design */
                      <>
                        <circle cx="1.5" cy="1.5" r="1.2" fill="#fff" opacity="0.35" />
                        <circle cx="4.5" cy="4.5" r="1.5" fill="#1e293b" opacity="0.5" />
                        <rect x="3.5" y="1" width="1.8" height="1.8" rx="0.5" fill="#cbd5e1" opacity="0.4" />
                      </>
                    ) : (
                      /* Fine sand particles */
                      <>
                        <rect x="0.5" y="0.5" width="1" height="1" fill="#fef08a" opacity="0.5" />
                        <rect x="1.8" y="1.8" width="0.8" height="0.8" fill="#1e293b" opacity="0.3" />
                      </>
                    )}
                  </pattern>
                </defs>
                <rect width="100%" height="100%" fill={`url(#speckle-${sieveSize})`} />
              </svg>

              {/* Little 3D individual rock shadows/highlights for a highly realistic look */}
              <div className="absolute inset-2 rounded-full bg-black/15 filter blur-[1px] mix-blend-multiply" />
            </div>
          )}

          {/* Sieve size label engraved into outer frame wall */}
          <div 
            className="absolute -bottom-1 left-1/2 -translate-x-1/2 z-30 font-mono text-[7px] font-bold text-slate-400 border border-slate-500/20 bg-slate-900/90 px-1 py-0.5 rounded leading-none pointer-events-none"
            style={{ transform: 'rotateX(-68deg) translateZ(5px)' }}
          >
            {isPan ? "PAN" : `${sieveSize}mm`}
          </div>
        </div>
      </div>

      {/* MECHANICAL HEAVY-DUTY SHAKER BASE ATTACHED UNDER THE PAN */}
      {isLast && (
        <div className="absolute -bottom-8 left-6 right-6 h-10 z-30 pointer-events-none flex flex-col items-center">
          {/* Shaker motor plate block */}
          <div 
            className="w-32 h-6 rounded-t-lg border-2 border-[#1e293b] shadow-[0_-4px_10px_rgba(0,0,0,0.5)] flex items-center justify-around px-2"
            style={{
              background: 'linear-gradient(180deg, #334155 0%, #1e293b 60%, #0f172a 100%)',
            }}
          >
            {/* Rubber shock absorber icons */}
            <div className="w-2.5 h-3 bg-black rounded-b" />
            <div className="flex gap-1 items-center">
              {/* Small LED active indicators */}
              <div className={clsx("w-1.5 h-1.5 rounded-full", isShaking ? "bg-red-500 animate-ping" : "bg-green-500")} />
              <div className="text-[6px] font-mono text-slate-400 tracking-wider">SHAKER BASE</div>
            </div>
            <div className="w-2.5 h-3 bg-black rounded-b" />
          </div>
        </div>
      )}

      {/* FALLING PARTICLES STREAM (Subtle micro-animation showing sieves screening material) */}
      <div className="absolute inset-x-12 top-[42px] h-[36px] overflow-hidden pointer-events-none z-0">
        {spillParticles.map(p => (
          <div
            key={p.id}
            className="absolute rounded-full"
            style={{
              left: `${p.left}%`,
              width: `${p.size}px`,
              height: `${p.size}px`,
              backgroundColor: particleColor,
              opacity: 0,
              boxShadow: `0 0 2px ${particleColor}`,
              animation: `particle-fall 0.8s ease-in-out forwards`,
              animationDelay: `${p.delay}ms`
            }}
          />
        ))}
      </div>
    </div>
  );
}
