import React from 'react';
import { Check, Gift, LogIn, Target, X } from 'lucide-react';
import { Coin } from './Sheet';

// What to do next, always on screen: today's first unfinished mission, a
// reward waiting to be collected, or that today's coins are done.
export function nextGoal({ profile, signedIn, closed, capLeft }) {
  if (closed) return null;
  if (!signedIn) return { kind: 'signin', text: 'Sign in to earn coins' };
  if (!profile) return null;
  const missions = profile.missions || [];
  const ready = missions.find((m) => !m.claimed && m.progress >= m.target);
  if (capLeft === 0) return { kind: 'done', text: "Today's coins are done" };
  if (ready) return { kind: 'ready', text: `Collect +${ready.reward}`, sub: ready.title };
  // what you can do by walking comes first
  const EASE = { drops: 0, visits: 1, new_shop: 1, drop_value: 2, style: 3 };
  const todo = missions.filter((m) => !m.claimed).sort((a, b) => (EASE[a.metric] ?? 2) - (EASE[b.metric] ?? 2))[0];
  if (todo) return { kind: 'mission', text: todo.title, sub: `${Math.min(todo.progress, todo.target)} of ${todo.target}`, part: todo.target ? todo.progress / todo.target : 0, reward: todo.reward };
  if (!profile.streak?.claimed_today) return { kind: 'ready', text: `Collect +${profile.streak.reward}`, sub: 'Daily reward' };
  return { kind: 'done', text: 'All done for today' };
}
export function GoalPill({ goal, onClick }) {
  if (!goal) return null;
  const Icon = { signin: LogIn, ready: Gift, done: Check, mission: Target }[goal.kind];
  return (
    <button type="button" className={`pw-goal ${goal.kind}`} onClick={onClick} aria-label={`${goal.text}${goal.sub ? `, ${goal.sub}` : ''}. Open today's rewards`}>
      <Icon size={17} aria-hidden="true" />
      <span className="pw-min0"><strong>{goal.text}</strong>{goal.sub && <small>{goal.sub}{goal.reward ? <> · <Coin small />+{goal.reward}</> : null}</small>}
        {goal.kind === 'mission' && <i className="pw-goal-bar" aria-hidden="true"><b style={{ width: `${Math.round(Math.min(1, goal.part) * 100)}%` }} /></i>}
      </span>
    </button>
  );
}

// The first minute: three things to try, one at a time. Each ticks itself off
// when the player does it.
export const COACH_STEPS = [
  { id: 'walk', touch: ['Walk', 'Push the stick with your left thumb, or tap where you want to go.'], keys: ['Walk', 'Use W A S D or the arrow keys, or click where you want to go.'] },
  { id: 'look', touch: ['Look around', 'Drag anywhere on the screen. You can do it while you walk.'], keys: ['Look around', 'Hold the mouse button and drag. You can do it while you walk.'] },
  { id: 'coin', touch: ['Pick up a coin', 'Follow the yellow arrow at your feet and walk over it.'], keys: ['Pick up a coin', 'Follow the yellow arrow at your feet and walk over it.'] },
  { id: 'visit', touch: ['Visit a shop', 'Walk up to one, then tap the big button.'], keys: ['Visit a shop', 'Walk up to one, then press E or click the big button.'] },
];
export function Coach({ steps, at, touch, done, onSkip }) {
  const s = steps[at]; if (!s) return null;
  const [title, text] = touch ? s.touch : s.keys;
  return (
    <div className={`pw-coach${done ? ' done' : ''}`} role="status">
      <span className="pw-coach-n" aria-hidden="true">{done ? <Check size={17} strokeWidth={3} /> : at + 1}</span>
      <div className="pw-min0"><strong>{title}</strong><p>{text}</p>
        <span className="pw-coach-dots" aria-hidden="true">{steps.map((x, i) => <i key={x.id} className={i < at || (i === at && done) ? 'on' : i === at ? 'now' : ''} />)}</span>
      </div>
      <button type="button" className="pw-coach-x" onClick={onSkip} aria-label="Skip these tips"><X size={16} aria-hidden="true" /></button>
    </div>
  );
}
