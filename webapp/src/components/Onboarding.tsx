import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Sparkles, Terminal, Settings, Zap, ArrowRight, X } from 'lucide-react';

const ONBOARD_KEY = 'xm.onboarded.v2';

const STEPS = [
  {
    icon: <Sparkles className="h-6 w-6" />,
    title: 'Skills Panel',
    desc: 'Click the Skills button in the header to browse 20+ built-in skills. Or type @ in the composer to search instantly.',
    tag: 'Step 1',
  },
  {
    icon: <Terminal className="h-6 w-6" />,
    title: '@Skills / Commands',
    desc: 'Type @ for skill picker, / for command menu (clear, export, rename, memory). Both support keyboard navigation.',
    tag: 'Step 2',
  },
  {
    icon: <Zap className="h-6 w-6" />,
    title: '40 Tools Ready',
    desc: 'Search files, generate images, face swap, voice clone, convert documents, schedule tasks, visual testing. Just ask.',
    tag: 'Step 3',
  },
  {
    icon: <Settings className="h-6 w-6" />,
    title: 'Settings & Agents',
    desc: 'Click the gear icon to configure your model, set up the password vault, and install AI agents (pi, dsh, Hermes, OpenClaw).',
    tag: 'Step 4',
  },
];

export function shouldShowOnboarding(): boolean {
  try { return !localStorage.getItem(ONBOARD_KEY); } catch { return false; }
}
export function markOnboarded() {
  try { localStorage.setItem(ONBOARD_KEY, '1'); } catch { /* */ }
}

export default function Onboarding({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const s = STEPS[step];
  const isLast = step === STEPS.length - 1;

  function finish() {
    markOnboarded();
    onDone();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="shadow-pop relative w-[420px] rounded-2xl border bg-card p-8">
        <button className="absolute right-4 top-4 text-muted-foreground/50 hover:text-foreground" onClick={finish}>
          <X className="h-4 w-4" />
        </button>

        {/* Progress */}
        <div className="mb-8 flex justify-center gap-1.5">
          {STEPS.map((_, i) => (
            <span key={i} className={cn(
              'h-1 rounded-full transition-all duration-300',
              i === step ? 'w-7 bg-primary' : i < step ? 'w-3 bg-primary/50' : 'w-3 bg-muted-foreground/20',
            )} />
          ))}
        </div>

        {/* Icon */}
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-primary via-primary to-primary/60 shadow-lg">
          <div className="text-primary-foreground">{s.icon}</div>
        </div>

        {/* Content */}
        <div className="text-center">
          <div className="mb-2 text-[10px] font-semibold uppercase tracking-widest text-primary">{s.tag}</div>
          <h2 className="mb-2.5 text-xl font-bold tracking-tight">{s.title}</h2>
          <p className="mx-auto max-w-xs text-sm leading-relaxed text-muted-foreground">{s.desc}</p>
        </div>

        {/* Actions */}
        <div className="mt-8 flex items-center justify-between">
          {step > 0 ? (
            <Button variant="ghost" size="sm" onClick={() => setStep((v) => v - 1)} className="text-xs">
              Back
            </Button>
          ) : <span />}
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={finish} className="text-xs text-muted-foreground">
              Skip
            </Button>
            {isLast ? (
              <Button onClick={finish} className="gap-1.5 px-5">
                Get Started <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            ) : (
              <Button onClick={() => setStep((v) => v + 1)} className="gap-1.5 px-5">
                Next <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
