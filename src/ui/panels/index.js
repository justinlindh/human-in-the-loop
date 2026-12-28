import { h } from '../dom.js';
import { MENU } from '../menu.js';
import { buildPanel } from './build.js';
import { staffPanel } from './staff.js';
import { marketingPanel } from './marketing.js';
import { modelsPanel } from './models.js';
import { automationPanel, policiesPanel } from './automation.js';
import { opsPanel } from './ops.js';
import { officePanel } from './office.js';
import { reportsPanel } from './reports.js';
import { mailPanel } from './mail.js';
import { goalsPanel } from './goals.js';

const stub = (label) => ({
  build: () => ({ el: h('div.empty', { text: `${label} is on its way.` }) }),
});

export const PANELS = {
  ...Object.fromEntries(MENU.map((m) => [m.id, stub(m.label)])),
  build: { title: 'Build', wide: true, build: (ctx, arg) => buildPanel(ctx, arg) },
  staff: { title: 'Staff', wide: true, build: (ctx, arg) => staffPanel(ctx, arg) },
  marketing: { title: 'Marketing', wide: true, build: (ctx, arg) => marketingPanel(ctx, arg) },
  models: { title: 'Model Vendors', wide: true, build: (ctx) => modelsPanel(ctx) },
  automation: { title: 'Automation', wide: true, build: (ctx) => automationPanel(ctx) },
  policies: { title: 'Policies', wide: true, build: (ctx, arg) => policiesPanel(ctx, arg) },
  ops: { title: 'Ops and Security', wide: true, build: (ctx) => opsPanel(ctx) },
  office: { title: 'Office', wide: true, build: (ctx, arg) => officePanel(ctx, arg) },
  reports: { title: 'Reports', wide: true, build: (ctx, arg) => reportsPanel(ctx, arg) },
  // A tab of Company; before that menu is there the same list shows in a box.
  goals: { title: 'Goals', icon: 'star', accent: '#ffb020', wide: true, build: () => goalsPanel() },
  // No bottom button: the envelope in the top bar opens it.
  mail: { title: 'Mail', icon: 'mail', accent: '#4f8cff', wide: true, build: (ctx, arg) => mailPanel(ctx, arg) },
};
