import { N_ } from './appText.js';

// Words User Management shows that come from the database or the server, in English: a team can read
// Sellio in different languages, so what's stored stays English and each person sees it in theirs.

// The names and descriptions Sellio gives a shop's roles: at sign-up (complete-onboarding), a home
// seller's upgrade, a new outlet, Setup Default Roles and the templates (TenantContext).
const GIVEN = [
  N_('Owner'), N_('Admin'), N_('Manager'), N_('Cashier'), N_('Waiter'), N_('Chef'), N_('Staff'),
  N_('Kitchen Staff'), N_('Inventory Staff'),
  N_('staff'), // what an import gives a row without a role
  N_('Shop owner with full access'), N_('Business owner with full access'),
  N_('Tenant owner with full control'), N_('Full control within the tenant'),
  N_('Manage products, inventory, and staff'), N_('Day-to-day operations management'),
  N_('Process orders and payments'), N_('Take orders and manage tables'),
  N_('View and update order preparation status'), N_('Stock and inventory management'),
  N_('Basic staff access'),
];

// A role's name or description as the person reads it. One the shop typed itself shows as typed.
export function roleWords(text, t) {
  return GIVEN.includes(text) ? t(text) : text;
}

// The other way, for saving: "收银员" from the Cashier template is stored as Cashier.
export function roleStored(text, t) {
  return GIVEN.find((words) => t(words) === text) ?? text;
}

// A staff login's status. The import's preview writes it as the file does, without a capital.
const STATUS = { active: N_('Active'), invited: N_('Invited'), suspended: N_('Suspended') };
const STATUS_IN_FILE = { active: N_('active'), invited: N_('invited'), suspended: N_('suspended') };
export function staffStatus(status, t) {
  return STATUS[status] ? t(STATUS[status]) : status;
}
export function staffStatusInFile(status, t) {
  return STATUS_IN_FILE[status] ? t(STATUS_IN_FILE[status]) : status;
}

// What createStaffUser and resetStaffPassword answer when they say no, word for word. The dialogs
// pass the answer through t; this list is what gives it a translation (scripts/check-app-text.mjs).
export const STAFF_SERVER_SAYS = [
  N_('A user with this phone number has already been registered'),
  N_('You do not have permission to create staff for this tenant'),
  N_('The selected role does not belong to this tenant'),
  N_('Owner access cannot be assigned through staff creation'),
  N_('Could not create staff account'),
  N_('Password must be at least 6 characters'),
  N_('Password must be at least 8 characters'),
  N_('You do not have permission to reset staff passwords'),
  N_('Staff member not found in this tenant'),
  N_('Owner passwords cannot be reset through staff management'),
  N_('Use your own account settings to change your password'),
  N_('The linked staff account could not be found'),
  N_('The linked sign-in account could not be found'),
  N_('Could not reset the staff password'),
  N_('Authentication required'),
  N_('Invalid or expired session'),
  N_('Missing required fields'),
];
