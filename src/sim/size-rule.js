import { B } from './balance.js';
import { registerSystem } from './registry.js';
import { emitChat } from './chat.js';
import { fullSize } from './products.js';

// A company loaded from before its size cost it anything hears in its first week that prices will slip.
export function sizeRuleSystem(ctx) {
  const { state } = ctx;
  if (state.flags.sizeEaseWeek !== state.week) return;
  const cut = B.companySize.price * fullSize(state);
  if (cut < B.companySize.noticePrice) return;
  const here = state.staff.filter((p) => p.mood !== 'away');
  const person = here.find((p) => p.assignment.type === 'sales') ?? here.find((p) => p.role === 'sales') ?? here.find((p) => p.founder);
  emitChat(ctx, {
    person, from: person?.name ?? '@officebot', important: true,
    text: `We're big enough now that customers have started to haggle. Over the next three months they'll talk our prices down by up to ${Math.round(cut * 100)}%.`,
  });
}

registerSystem('size-rule', sizeRuleSystem, 2);
