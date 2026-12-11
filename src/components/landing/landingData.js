import {
  BarChart3,
  BellRing,
  Bot,
  Boxes,
  Building2,
  CircleDollarSign,
  GraduationCap,
  HeartPulse,
  Hotel,
  Info,
  Landmark,
  PackageSearch,
  Plane,
  QrCode,
  School,
  Ship,
  ShoppingBag,
  Sparkles,
  Store,
  Truck,
  Users,
  UtensilsCrossed,
  WandSparkles,
  Warehouse,
} from 'lucide-react';
import { plansFor } from '@/lib/plans';

export const SELLIO_COLORS = {
  orange: '#fb923c',
  pink: '#e0449a',
  purple: '#8b2fc9',
  ink: '#24123a',
  cream: '#fffaf7',
};

export const FEATURES = [
  {
    title: 'Beautiful online storefront',
    description: 'Launch a branded, mobile-first storefront your customers can order from immediately.',
    Icon: Store,
    tone: 'orange',
  },
  {
    title: 'QR and table ordering',
    description: 'Let dine-in guests browse, order and call for service directly from their table.',
    Icon: QrCode,
    tone: 'pink',
  },
  {
    title: 'Orders and kitchen display',
    description: 'Keep incoming orders, preparation and fulfilment moving through one clear workflow.',
    Icon: BellRing,
    tone: 'purple',
  },
  {
    title: 'Products and inventory',
    description: 'Manage variants, stock levels, imports, stocktakes and low-stock alerts.',
    Icon: Boxes,
    tone: 'orange',
  },
  {
    title: 'Business insights',
    description: 'Understand revenue, product performance, customers and inventory from practical reports.',
    Icon: BarChart3,
    tone: 'pink',
  },
  {
    title: 'Staff roles and permissions',
    description: 'Give owners, managers and staff the right access without sharing one account.',
    Icon: Users,
    tone: 'purple',
  },
  {
    title: 'Sellio AI assistance',
    description: 'Get help creating products and understanding sales, orders and inventory.',
    Icon: Bot,
    tone: 'orange',
  },
  {
    title: 'Designed for daily operations',
    description: 'Use Sellio as an installable app with notifications, printer support and custom themes.',
    Icon: WandSparkles,
    tone: 'pink',
  },
];

export const WORLD_DISTRICTS = [
  {
    key: 'airport',
    name: 'Airport',
    category: 'Airline / Hotel',
    status: 'future',
    Icon: Plane,
    color: '#38bdf8',
  },
  {
    key: 'port',
    name: 'Port',
    category: 'Transport / Shipping',
    status: 'future',
    Icon: Ship,
    color: '#14b8a6',
  },
  {
    key: 'mall',
    name: 'Mall',
    category: 'Retail / Interior Design',
    status: 'soon',
    Icon: ShoppingBag,
    color: '#a78bfa',
  },
  {
    key: 'restaurant',
    name: 'Restaurant',
    category: 'F&B',
    status: 'live',
    Icon: UtensilsCrossed,
    color: '#fb923c',
  },
  {
    key: 'school',
    name: 'School',
    category: 'Education / Courses',
    status: 'future',
    Icon: GraduationCap,
    color: '#facc15',
  },
  {
    key: 'clubhouse',
    name: 'Clubhouse',
    category: 'Wellness / Social',
    status: 'future',
    Icon: Sparkles,
    color: '#e0449a',
  },
  {
    key: 'hospital',
    name: 'Hospital',
    category: 'Clinic / Pharmacy',
    status: 'future',
    Icon: HeartPulse,
    color: '#f87171',
  },
  {
    key: 'bank',
    name: 'Bank',
    category: 'Banking / Investment',
    status: 'future',
    Icon: Landmark,
    color: '#60a5fa',
  },
  {
    key: 'info',
    name: 'Info',
    category: 'Helpdesk by Apptelier',
    status: 'info',
    Icon: Info,
    color: '#22d3ee',
  },
];

export const PRODUCT_VIEWS = [
  {
    key: 'storefront',
    label: 'Storefront',
    title: 'A storefront that feels like your brand',
    description: 'Customers can browse categories, choose variants and place orders from any device.',
    Icon: Store,
  },
  {
    key: 'orders',
    label: 'Orders',
    title: 'Every order, clearly organised',
    description: 'See what is new, preparing and ready without losing track during a busy service.',
    Icon: BellRing,
  },
  {
    key: 'inventory',
    label: 'Inventory',
    title: 'Know what is running low',
    description: 'Track stock, make adjustments and review inventory activity from one workspace.',
    Icon: Warehouse,
  },
  {
    key: 'insights',
    label: 'Insights',
    title: 'Make decisions with useful data',
    description: 'Review revenue, products and customer activity without building spreadsheets.',
    Icon: BarChart3,
  },
  {
    key: 'assistant',
    label: 'Sellio AI',
    title: 'A helpful assistant inside your business',
    description: 'Ask questions about sales and inventory or get help preparing product content.',
    Icon: Bot,
  },
];

// Prices, Stripe links and features come from lib/plans.js (shared with the
// app's pricing screens); this adds the landing page's presentation fields.
const LANDING_PLAN_STYLE = {
  starter: { description: 'For small businesses getting online.', badge: null, accent: '#3b82f6' },
  growth: { description: 'For growing teams and busier operations.', badge: 'Most popular', accent: '#8b2fc9' },
  pro: { description: 'For businesses that need maximum scale.', badge: null, accent: '#e0449a' },
};

// region: 'SG' (Singapore and Malaysia) or 'ID' (Indonesia's prices), lib/plans.js.
export function landingPlans(region = 'SG') {
  return plansFor(region).map((plan) => ({
    ...plan,
    ...LANDING_PLAN_STYLE[plan.key],
    links: { monthly: plan.links.monthly, annual: plan.links.yearly },
  }));
}

export const PLANS = landingPlans('SG');

export const ROADMAP = [
  {
    title: 'Sellio Coins',
    description: 'Earn rewards through useful merchant activity and future marketplace participation.',
    Icon: CircleDollarSign,
  },
  {
    title: 'Seasonal storefronts',
    description: 'Decorate storefronts for Chinese New Year, Christmas and community events.',
    Icon: Sparkles,
  },
  {
    title: 'Merchant quests',
    description: 'Complete growth missions, unlock achievements and improve storefront visibility.',
    Icon: PackageSearch,
  },
  {
    title: 'Marketplace discovery',
    description: 'Help customers roam between districts, find merchants and support local businesses.',
    Icon: Building2,
  },
];

export const HOW_IT_WORKS = [
  { number: '01', title: 'Create your account', description: 'Choose a plan and begin your seven-day trial.' },
  { number: '02', title: 'Set up your business', description: 'Add your brand, hours, products and team.' },
  { number: '03', title: 'Design your storefront', description: 'Apply your colours and organise the customer experience.' },
  { number: '04', title: 'Share and receive orders', description: 'Use your storefront link or table QR codes.' },
  { number: '05', title: 'Learn and grow', description: 'Track performance with reports and Sellio AI.' },
];

export const SUPPORTING_ICONS = {
  Hotel,
  School,
  Truck,
};

// The questions on the start page, and its FAQPage structured data (landingSchema.js).
export const FAQ_ITEMS = [
  { question: 'What is Sellio?', answer: 'Sellio is a POS, online ordering and marketplace app in Singapore, Malaysia and Indonesia. Businesses run their counter, kitchen and storefront on it, and anyone can buy new or pre-loved items from shops and home sellers on Sellio Explore.' },
  { question: 'Is this the same Sellio as other apps with that name?', answer: 'No. Sellio at sellio.sg is operated by SELLIO PTE. LTD. (UEN 202201201M) in Singapore and built by Apptelier. It is not connected to other products or companies called Sellio, or with a similar name.' },
  { question: 'How do customers find my shop?', answer: 'Through your own storefront link, your table QR codes and Sellio Explore, a public feed where anyone can browse items from Sellio shops without an account. Your shop is listed on Explore by default and you can switch it off in Settings.' },
  { question: 'What happens when a customer selects my storefront?', answer: 'They land on your branded storefront, where they can browse your products and order directly from you.' },
  { question: 'Can my storefront keep its own branding?', answer: 'Yes. Your storefront keeps its own colours, logo, products, imagery and content.' },
  { question: 'What is Sellio World?', answer: 'Sellio World is a marketplace map we are building, where merchants get a storefront in an F&B, Retail or Services district. It is coming soon, with F&B opening first.' },
  { question: 'How will Sellio Coins work?', answer: 'Sellio Coins are coming with Sellio World. The plan is for merchants to earn coins through marketplace activity and milestones and spend them on cosmetic storefront upgrades. Details will be shared before launch.' },
  { question: 'Are seasonal decorations available?', answer: 'Not yet. Seasonal storefront decorations for occasions such as Chinese New Year and Christmas are planned alongside Sellio World.' },
  { question: 'Do customers need an account to browse or order?', answer: 'Not to browse: anyone can look through Sellio Explore and storefronts. A business\'s customers order on the web and at its tables without an account. Buying from a home seller, or anything in the Sellio app, needs a free Sellio account, which holds the order and its QR code for collection or delivery.' },
];
