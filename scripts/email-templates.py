#!/usr/bin/env python3
"""Sellio's Supabase Auth emails. Writes supabase/templates/*.html, which are pasted into the
Supabase dashboard (Authentication -> Emails -> Templates); see supabase/templates/README.md.

Alvin, 5-6 Nov 2026: a professional "Verify my email" email in place of Supabase's "Your Magic
Link" (the IDEKU email was the model), and Join's button says it sends a verification email.
Then (6 Nov) both emails take the button, colours, warning and footer of the reset email he
already had ("Sent by Sellio · Powered by Apptelier"); the rest is this layout (logo, icon,
heading, "Hi there,", text, "Cheers, The Sellio Team", the link to copy).

Every email address that Join sends a link to gets the verify email: Supabase confirms new
accounts at once here, so it sends its "Magic Link" template for new and existing addresses
alike (and "Confirm signup" only if "Confirm email" is ever turned on). Both templates are the
same verify email; only the link's type differs.

Alvin, 17 Nov 2026: log in with an email code. The login page's "Email me a code" sends the
same Magic Link template with https://sellio.sg/Auth as its redirect (src/pages/Auth.jsx,
LOGIN_CODE_REDIRECT), so the template has two versions: for that redirect a sign-in email with
the 6-digit code ({{ .Token }}) and no link, otherwise the verify email. The subject has the
same two versions (Supabase reads subjects as templates too).

The links go straight to sellio.sg with the link's token (token_hash), not through Supabase
first: Join and Auth exchange it there (verifyOtp), so the email shows Sellio's own address, a
mail scanner that opens the link is much less likely to use it up, on Android it opens Sellio's
app (sellio.sg/Join and /Auth are app links), and a link to a closed account opens the
closed-account screen. The link to copy is the button's own link.

It also writes Sellio's own welcome emails, which Sellio sends itself (not Supabase Auth), into
public/branding/welcome/emails.json, which the welcome-email function reads from sellio.sg: see
WELCOME_TEXT below.

Run: python3 scripts/email-templates.py
"""
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'supabase' / 'templates'
# The welcome emails' pictures and words go on the website, in public/branding/welcome/ (served as
# they are, never in the apps' bundle: scripts/build-app.mjs leaves the folder out), where the
# welcome-email function reads emails.json.
WELCOME_DIR = ROOT / 'public' / 'branding' / 'welcome'
WELCOME_OUT = WELCOME_DIR / 'emails.json'

FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
# Alvin's reset email: page, bar, text and link colours, the orange button, the warning box.
PAGE = '#f8fafc'
BAR = 'linear-gradient(to right,#fb923c,#e0449a,#8b5cf6)'
BAR_SOLID = '#e0449a'
INK = '#0f172a'
BODY = '#64748b'
MUTED = '#94a3b8'
LINE = '#f1f5f9'
LINK = '#6366f1'
FOOTER_LINK = '#fb923c'
BUTTON = 'linear-gradient(to bottom,#ffaa6e,#fe7824,#e86a1a)'
BUTTON_SOLID = '#fe7824'   # for mail apps that don't draw gradients (Outlook on Windows)
WARN_BG = '#fef9ee'
WARN_LINE = '#fde68a'
WARN_INK = '#92400e'
SITE = 'https://sellio.sg'
LOGO = f'{SITE}/branding/sellio-logo-email.png'   # 144x168, shown at 55x64
SUPPORT = 'hello@sellio.sg'
# No company line in the footers (Alvin, 16 Dec 2026: off every email). It had been added on
# 29 Nov 2026 for Companies Act 1967 s144, which asks for the company's name and registration
# number on its business letters, notices and publications.
CODE_BG = '#fff7ed'
CODE_LINE = '#fed7aa'
MONO = "'SF Mono',Menlo,Consolas,'Courier New',monospace"

VERIFY = {
    'subject': '[Sellio] Please verify your email address',
    'preheader': 'Confirm your email address to finish setting up your Sellio account.',
    'icon': f'{SITE}/branding/email-icon-mail.png',
    'heading': 'Verify your email to get started',
    'paragraphs': [
        'Thank you for signing up for Sellio!',
        f'To keep your account secure, we just need to confirm that <strong style="color:{INK};">{{{{ .Email }}}}</strong> '
        'belongs to you. Tap the button below. It only takes a second.',
        'Once verified, we’ll guide you through setting up your account and opening your shop.',
    ],
    'button': 'Verify my email',
    'warning': 'This link expires in <strong>1 hour</strong>. If you didn’t sign up for Sellio, '
               'you can safely ignore this email.',
}

# The login page's email code (Alvin, 17 Nov 2026): the code to type in, no link (the login
# page asked for a code, and a link would sign in wherever the email is opened).
LOGIN_REDIRECT = f'{SITE}/Auth'
SIGN_IN_CODE = {
    'subject': '[Sellio] Your sign-in code is {{ .Token }}',
    'title': 'Your Sellio sign-in code',
    'preheader': 'Your Sellio sign-in code is {{ .Token }}. It expires in 1 hour.',
    'icon': f'{SITE}/branding/email-icon-key.png',
    'heading': 'Your sign-in code',
    'paragraphs': [
        f'Use this code to log in to Sellio as <strong style="color:{INK};">{{{{ .Email }}}}</strong>. '
        'Type it on the login page, where you asked for it.',
    ],
    'code': '{{ .Token }}',
    'warning': 'This code expires in <strong>1 hour</strong>. Never share it: Sellio will never ask you for it. '
               'If you didn’t try to log in, you can safely ignore this email.',
}


def by_redirect(login, other):
    # One template, two emails: the login page's code, or the other (Go template).
    return f'{{{{ if eq .RedirectTo "{LOGIN_REDIRECT}" }}}}{login}{{{{ else }}}}{other}{{{{ end }}}}'


TEMPLATES = [
    {**VERIFY, 'file': 'verify-email.html', 'dashboard': 'Magic Link',
     'link': f'{SITE}/Join?token_hash={{{{ .TokenHash }}}}&amp;type=magiclink', 'login_code': SIGN_IN_CODE},
    {**VERIFY, 'file': 'verify-email-signup.html', 'dashboard': 'Confirm signup',
     'link': f'{SITE}/Join?token_hash={{{{ .TokenHash }}}}&amp;type=signup'},
    {
        'file': 'reset-password.html',
        'dashboard': 'Reset Password',
        'subject': 'Reset your Sellio password',
        'preheader': 'Choose a new password for your Sellio account.',
        'icon': f'{SITE}/branding/email-icon-key.png',
        'heading': 'Reset your password',
        'paragraphs': [
            f'We got a request to reset the password for your Sellio account, <strong style="color:{INK};">{{{{ .Email }}}}</strong>. '
            'Tap the button below to choose a new one.',
        ],
        'button': 'Reset Password',
        'link': f'{SITE}/Auth?type=recovery&amp;token_hash={{{{ .TokenHash }}}}',
        'warning': 'This link expires in <strong>1 hour</strong>. If you didn’t request a password reset, '
                   'you can safely ignore this email — your password will not change.',
    },
]


def action(t, text):
    if 'code' in t:
        # The code, big and spaced out, in a soft orange box (copies as the digits alone).
        return f'''<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:8px auto 0 auto;">
<tr><td align="center" bgcolor="{CODE_BG}" style="border-radius:14px;background-color:{CODE_BG};border:1px solid {CODE_LINE};padding:16px 20px 16px 30px;">
<span style="font-family:{MONO};font-size:34px;line-height:40px;font-weight:700;letter-spacing:10px;color:{INK};">{t['code']}</span>
</td></tr>
</table>'''
    return f'''<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:8px auto 0 auto;">
<tr><td align="center" bgcolor="{BUTTON_SOLID}" style="border-radius:12px;background-color:{BUTTON_SOLID};background-image:{BUTTON};">
<a href="{t['link']}" target="_blank" style="display:inline-block;padding:14px 32px;{text}font-size:15px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:12px;">{t['button']}</a>
</td></tr>
</table>'''


def copy_link(t, text):
    if 'code' in t:
        return '<div style="height:28px;line-height:28px;font-size:0;">&nbsp;</div>'
    return f'''<p style="margin:20px 0 6px 0;{text}font-size:12px;line-height:18px;color:{MUTED};">Button not working? Copy and paste this link into your browser:</p>
<p style="margin:0 0 28px 0;{text}font-size:11px;line-height:17px;color:{LINK};word-break:break-all;"><a href="{t['link']}" target="_blank" style="color:{LINK};text-decoration:underline;word-break:break-all;">{t['link']}</a></p>'''


def page(t):
    text = f'font-family:{FONT};'
    paragraphs = '\n'.join(
        f'<p style="margin:0 0 16px 0;{text}font-size:15px;line-height:24px;color:{BODY};">{p}</p>'
        for p in t['paragraphs'])
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>{t.get('title', t['subject'])}</title>
</head>
<body style="margin:0;padding:0;background-color:{PAGE};{text}-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">{t['preheader']}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:{PAGE};">
<tr><td align="center" style="padding:40px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background-color:#ffffff;border-radius:16px;border-collapse:separate;overflow:hidden;box-shadow:0 1px 8px rgba(0,0,0,0.08);">
<tr><td height="4" bgcolor="{BAR_SOLID}" style="height:4px;line-height:4px;font-size:0;background-color:{BAR_SOLID};background-image:{BAR};border-radius:16px 16px 0 0;">&nbsp;</td></tr>
<tr><td align="center" style="padding:28px 32px 20px 32px;border-bottom:1px solid {LINE};">
<a href="{SITE}" target="_blank" style="text-decoration:none;"><img src="{LOGO}" width="55" height="64" alt="Sellio" style="display:block;border:0;outline:none;text-decoration:none;"></a>
</td></tr>
<tr><td align="center" style="padding:32px 36px 4px 36px;">
<img src="{t['icon']}" width="64" height="64" alt="" style="display:block;border:0;outline:none;">
<h1 style="margin:20px 0 0 0;{text}font-size:24px;line-height:32px;font-weight:700;color:{INK};">{t['heading']}</h1>
</td></tr>
<tr><td style="padding:28px 36px 0 36px;">
<p style="margin:0 0 16px 0;{text}font-size:15px;line-height:24px;font-weight:700;color:{INK};">Hi there,</p>
{paragraphs}
{action(t, text)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0 0;">
<tr><td style="background-color:{WARN_BG};border:1px solid {WARN_LINE};border-radius:10px;padding:12px 16px;">
<p style="margin:0;{text}font-size:12px;line-height:18px;color:{WARN_INK};">⚠️ {t['warning']}</p>
</td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:28px 0 0 0;"><div style="border-top:1px solid {LINE};height:1px;line-height:1px;font-size:1px;">&nbsp;</div></td></tr></table>
<p style="margin:24px 0 0 0;{text}font-size:15px;line-height:24px;color:{BODY};">Cheers,<br><strong style="color:{INK};">The Sellio Team</strong></p>
{copy_link(t, text)}
</td></tr>
<tr><td style="padding:16px 32px 24px 32px;border-top:1px solid {LINE};">
<p style="margin:0;{text}font-size:11px;line-height:18px;color:{MUTED};text-align:center;">Sent by <strong>Sellio</strong> · Powered by Apptelier<br>Need help? <a href="mailto:{SUPPORT}" style="color:{FOOTER_LINK};text-decoration:none;">{SUPPORT}</a></p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
'''


# The welcome emails (Alvin, 29 Nov 2026: "with the new beautiful login interface style in the
# email so users would feel welcomed"). Not Supabase Auth emails: Sellio sends one itself once a
# new account has chosen what it's here for (supabase/functions/welcome-email), not when it
# verifies its email. One for each path: a free home shop opened, a business started, or Explore
# and buy; each in the person's language, EN, 中文, BM or ID, the app's four (Alvin: "It should
# adapt according to what users language are", for the Singapore, Malaysia and Indonesia
# markets), in the words of each language's glossary (src/locales/*/GLOSSARY.md). Their look is
# the sign-in pages': the soft peach page, the striped awning and stall on the card's top edge
# (rendered from components/auth/JoinStall.jsx into welcome/top.png), cards with the account
# page's icon tiles (welcome/step-*.png, rendered from .account-choice-icon), the orange button, and
# Google's own "Get it on Google Play" badge in that language (welcome/google-play-<lang>.png, from
# Google's badge generator; never redrawn or recoloured). Filled in when sent: {{name}},
# {{email}}, and for shops {{shop}}, {{shop_link}} and {{shop_link_text}}. A business already
# paying (no trial) gets its intro_paid line. Mail apps that draw no gradients get the plain colours.
WELCOME_PAGE = '#fdf6f2'
WELCOME_GLOW = 'radial-gradient(ellipse at top left,#faeee6 0%,#fdf6f2 30%,#ffffff 60%,#fdf4f0 100%)'
HEAD_INK = '#1e293b'
CARD_LINE = '#e2e8f0'
PLAY = 'https://play.google.com/store/apps/details?id=sg.sellio.app'   # SELLIO PTE. LTD.'s own listing since 16 Dec 2026
WHATSAPP = '+65 8962 7927'   # src/lib/plans.js SELLIO_WHATSAPP
WELCOME_TOP = f'{SITE}/branding/welcome/top.png'   # 1120x542, shown 560 wide
WELCOME_LANGS = {'en': 'en', 'zh': 'zh-Hans', 'ms': 'ms', 'id': 'id'}
LINK_STYLE = 'color:#ea580c;font-weight:600;text-decoration:none;'
# What each card is and where it goes; its words are in WELCOME_TEXT.
WELCOME_CARDS = {
    'shop': [
        {'icon': 'listing', 'bg': '#fff5fa', 'line': '#fbcfe8', 'link': f'{SITE}/explore/listings'},
        {'icon': 'share', 'link': '{{shop_link}}'},
        {'icon': 'handover'},
    ],
    'business': [
        {'icon': 'menu', 'bg': '#fff5fa', 'line': '#fbcfe8', 'link': f'{SITE}/Products'},
        {'icon': 'qr', 'link': f'{SITE}/Tables'},
        {'icon': 'staff', 'link': f'{SITE}/UserManagement'},
    ],
    'buyer': [
        {'icon': 'explore', 'bg': '#fff7ed', 'line': '#fed7aa', 'link': f'{SITE}/explore'},
        {'icon': 'like', 'link': f'{SITE}/explore/likes'},
        {'icon': 'collect', 'link': f'{SITE}/explore/purchases'},
    ],
}
WELCOME_BUTTONS = {'shop': f'{SITE}/explore/listings', 'business': f'{SITE}/Dashboard', 'buyer': f'{SITE}/explore'}
SHOP_LINK = '<span style="color:#ea580c;font-weight:600;">{{shop_link_text}}</span>'
MY_ACCOUNT = f'<a href="{SITE}/Account" target="_blank" style="{LINK_STYLE}">%s</a>'
NOWRAP = '<span style="white-space:nowrap;">%s</span>'
B = '<strong style="color:#1e293b;">{{shop}}</strong>'
WELCOME_TEXT = {
    'en': {
        'title': 'Welcome to Sellio',
        'h1': 'Welcome to {sellio}, {{name}}!',
        'reply': 'Questions? Just reply to this email. We read every one.',
        'cheers': 'Cheers,', 'team': 'The Sellio Team',
        'why': 'You’re getting this because you {why} with {{email}}.',
        'sent': 'Sent by <strong>Sellio</strong> · Powered by Apptelier', 'help': 'Need help?',
        'play_alt': 'Get it on Google Play',
        'shop': {
            'subject': 'Your Sellio shop is open, {{name}}!',
            'preheader': '{{shop}} is open. Add your first listing and share your shop link.',
            'intro': f'{B} is open. Here’s how to get your first order:',
            'cards': [
                ('Add your first listing', 'A few photos, a price and some words about it. Your free shop takes up to 10.'),
                ('Share your shop link', f'{SHOP_LINK} on WhatsApp, Instagram or wherever your buyers are.'),
                ('Scan to hand over', 'When a buyer collects, scan the QR on their phone. That completes the order.'),
            ],
            'button': 'Add my first listing',
            'note': 'Your free shop: up to 10 listings and 100 orders a month, no card needed.',
            'why': 'opened a free shop on Sellio',
        },
        'business': {
            'subject': 'Welcome to Sellio, {{shop}} is ready',
            'preheader': 'Your 7-day free trial has started. Here’s how to get set up.',
            'preheader_paid': 'Your plan is active. Here’s how to get set up.',
            'intro': f'{B} is ready, and your 7-day free trial has started. Three steps to your first order:',
            'intro_paid': f'{B} is ready, and your plan is active. Three steps to your first order:',
            'cards': [
                ('Add your menu or products', 'Take a photo of your menu and Sellio fills in the items, or add them one by one.'),
                ('Print your QR codes', 'Customers scan, order and pay from their table or your counter.'),
                ('Add your staff', 'Give each person their own login, from the counter to the kitchen.'),
            ],
            'button': 'Go to my dashboard',
            'note': 'Want a hand setting up? WhatsApp us on ' + NOWRAP % WHATSAPP + '.',
            'why': 'started a business on Sellio',
        },
        'buyer': {
            'subject': 'Welcome to Sellio, {{name}}!',
            'preheader': 'Discover local shops and home sellers, and order from them in one place.',
            'intro': 'Discover local shops and home sellers, and order from them, all in one place.',
            'cards': [
                ('See what’s nearby', 'Food, bakes and handmade things from shops and home sellers around you.'),
                ('Like and chat', 'Keep what you like in one place, and chat with the seller before you buy.'),
                ('Collect with your QR', 'For a home seller’s order, show the QR on your phone when you collect.'),
            ],
            'button': 'Start exploring',
            'note': 'Want to sell too? Open a free shop any time from ' + MY_ACCOUNT % 'My account' + '.',
            'why': 'joined Sellio',
        },
    },
    'zh': {
        'title': '欢迎来到 Sellio',
        'h1': '欢迎来到 {sellio}，{{name}}！',
        'reply': '有疑问？直接回复这封邮件即可，每一封我们都会看。',
        'cheers': '祝好，', 'team': 'Sellio 团队',
        'why': '您收到这封邮件，是因为您用 {{email}} {why}。',
        'sent': '由 <strong>Sellio</strong> 发送 · 技术支持：Apptelier', 'help': '需要帮助？',
        'play_alt': '在 Google Play 下载',
        'shop': {
            'subject': '{{name}}，您的 Sellio 店铺开张了！',
            'preheader': '{{shop}} 已开张。发布第一件商品，并分享您的店铺链接。',
            'intro': f'{B} 已开张。三步迎来您的第一张订单：',
            'cards': [
                ('发布第一件商品', '几张照片、一个价格，再写几句介绍。免费店铺最多可发布 10 件商品。'),
                ('分享您的店铺链接', f'把 {SHOP_LINK} 发到 WhatsApp、Instagram，或任何有买家的地方。'),
                ('扫码交货', '买家取货时，扫描他们手机上的二维码，订单即告完成。'),
            ],
            'button': '发布第一件商品',
            'note': '免费店铺：每月最多 10 件商品、100 张订单，无需绑卡。',
            'why': '在 Sellio 开设了免费店铺',
        },
        'business': {
            'subject': '欢迎来到 Sellio，{{shop}} 已准备就绪',
            'preheader': '您的 7 天免费试用已开始。来看看如何完成设置。',
            'preheader_paid': '您的方案已生效。来看看如何完成设置。',
            'intro': f'{B} 已准备就绪，您的 7 天免费试用也已开始。三步迎来第一张订单：',
            'intro_paid': f'{B} 已准备就绪，您的方案已生效。三步迎来第一张订单：',
            'cards': [
                ('添加菜单或商品', '拍下您的菜单，Sellio 会帮您填好菜品；也可以逐一添加。'),
                ('打印您的二维码', '顾客在桌位或收银台扫码，即可下单付款。'),
                ('添加员工', '从收银台到厨房，每位员工都有自己的账号。'),
            ],
            'button': '前往概览',
            'note': '需要帮忙设置？WhatsApp 我们：' + NOWRAP % WHATSAPP + '。',
            'why': '在 Sellio 开始了您的生意',
        },
        'buyer': {
            'subject': '欢迎来到 Sellio，{{name}}！',
            'preheader': '发现本地店铺和居家卖家，一站式下单。',
            'intro': '发现本地店铺和居家卖家，并直接向他们下单，一站搞定。',
            'cards': [
                ('看看附近有什么', '您身边的店铺和居家卖家带来的美食、烘焙和手作好物。'),
                ('喜欢和聊天', '把喜欢的商品收在一处，购买前还可以先和卖家聊聊。'),
                ('凭二维码取货', '向居家卖家下单后，取货时出示您手机上的二维码。'),
            ],
            'button': '开始逛逛',
            'note': '也想开店？随时在' + MY_ACCOUNT % '“我的账号”' + '开设免费店铺。',
            'why': '加入了 Sellio',
        },
    },
    'ms': {
        'title': 'Selamat datang ke Sellio',
        'h1': 'Selamat datang ke {sellio}, {{name}}!',
        'reply': 'Ada soalan? Balas sahaja e-mel ini. Kami membaca setiap satu.',
        'cheers': 'Salam mesra,', 'team': 'Pasukan Sellio',
        'why': 'Anda menerima e-mel ini kerana anda {why} dengan {{email}}.',
        'sent': 'Dihantar oleh <strong>Sellio</strong> · Dikuasakan oleh Apptelier', 'help': 'Perlukan bantuan?',
        'play_alt': 'Dapatkan di Google Play',
        'shop': {
            'subject': 'Kedai Sellio anda sudah dibuka, {{name}}!',
            'preheader': '{{shop}} sudah dibuka. Tambah produk pertama anda dan kongsi pautan kedai anda.',
            'intro': f'{B} sudah dibuka. Tiga langkah untuk pesanan pertama anda:',
            'cards': [
                ('Tambah produk pertama anda', 'Beberapa foto, harga dan sedikit penerangan. Kedai percuma anda boleh memuatkan sehingga 10 produk.'),
                ('Kongsi pautan kedai anda', f'{SHOP_LINK} di WhatsApp, Instagram atau di mana sahaja pembeli anda berada.'),
                ('Imbas semasa serahan', 'Apabila pembeli datang mengambil, imbas kod QR pada telefon mereka. Pesanan pun selesai.'),
            ],
            'button': 'Tambah produk pertama saya',
            'note': 'Kedai percuma anda: sehingga 10 produk dan 100 pesanan sebulan, tiada kad diperlukan.',
            'why': 'membuka kedai percuma di Sellio',
        },
        'business': {
            'subject': 'Selamat datang ke Sellio, {{shop}} sudah sedia',
            'preheader': 'Percubaan percuma 7 hari anda sudah bermula. Begini cara untuk bermula.',
            'preheader_paid': 'Pelan anda sudah aktif. Begini cara untuk bermula.',
            'intro': f'{B} sudah sedia, dan percubaan percuma 7 hari anda sudah bermula. Tiga langkah untuk pesanan pertama anda:',
            'intro_paid': f'{B} sudah sedia, dan pelan anda sudah aktif. Tiga langkah untuk pesanan pertama anda:',
            'cards': [
                ('Tambah menu atau produk anda', 'Ambil foto menu anda dan Sellio akan mengisikan itemnya, atau tambah satu demi satu.'),
                ('Cetak kod QR anda', 'Pelanggan imbas, pesan dan bayar dari meja mereka atau di kaunter anda.'),
                ('Tambah kakitangan anda', 'Beri setiap orang log masuk sendiri, dari kaunter hingga ke dapur.'),
            ],
            'button': 'Pergi ke Papan Pemuka',
            'note': 'Perlukan bantuan untuk bermula? WhatsApp kami di ' + NOWRAP % WHATSAPP + '.',
            'why': 'memulakan perniagaan di Sellio',
        },
        'buyer': {
            'subject': 'Selamat datang ke Sellio, {{name}}!',
            'preheader': 'Temui kedai tempatan dan penjual dari rumah, dan buat pesanan daripada mereka di satu tempat.',
            'intro': 'Temui kedai tempatan dan penjual dari rumah, dan buat pesanan daripada mereka, semuanya di satu tempat.',
            'cards': [
                ('Lihat apa yang ada berhampiran', 'Makanan, kek dan barangan buatan tangan daripada kedai dan penjual dari rumah di sekitar anda.'),
                ('Suka dan sembang', 'Simpan yang anda suka di satu tempat, dan sembang dengan penjual sebelum membeli.'),
                ('Ambil dengan kod QR anda', 'Untuk pesanan daripada penjual dari rumah, tunjukkan kod QR pada telefon anda semasa mengambil.'),
            ],
            'button': 'Mula meneroka',
            'note': 'Mahu menjual juga? Buka kedai percuma bila-bila masa di ' + MY_ACCOUNT % 'Akaun saya' + '.',
            'why': 'menyertai Sellio',
        },
    },
    'id': {
        'title': 'Selamat datang di Sellio',
        'h1': 'Selamat datang di {sellio}, {{name}}!',
        'reply': 'Ada pertanyaan? Cukup balas email ini. Kami membaca setiap email.',
        'cheers': 'Salam hangat,', 'team': 'Tim Sellio',
        'why': 'Anda menerima email ini karena Anda {why} dengan {{email}}.',
        'sent': 'Dikirim oleh <strong>Sellio</strong> · Didukung oleh Apptelier', 'help': 'Butuh bantuan?',
        'play_alt': 'Dapatkan di Google Play',
        'shop': {
            'subject': 'Toko Sellio Anda sudah buka, {{name}}!',
            'preheader': '{{shop}} sudah buka. Tambahkan produk pertama Anda dan bagikan tautan toko Anda.',
            'intro': f'{B} sudah buka. Tiga langkah menuju pesanan pertama Anda:',
            'cards': [
                ('Tambahkan produk pertama Anda', 'Beberapa foto, harga, dan sedikit deskripsi. Toko gratis Anda bisa memuat hingga 10 produk.'),
                ('Bagikan tautan toko Anda', f'{SHOP_LINK} di WhatsApp, Instagram, atau di mana pun pembeli Anda berada.'),
                ('Pindai saat serah terima', 'Saat pembeli mengambil pesanan, pindai kode QR di ponsel mereka. Pesanan pun selesai.'),
            ],
            'button': 'Tambahkan produk pertama saya',
            'note': 'Toko gratis Anda: hingga 10 produk dan 100 pesanan per bulan, tanpa kartu.',
            'why': 'membuka toko gratis di Sellio',
        },
        'business': {
            'subject': 'Selamat datang di Sellio, {{shop}} sudah siap',
            'preheader': 'Uji coba gratis 7 hari Anda sudah dimulai. Begini cara menyiapkannya.',
            'preheader_paid': 'Paket Anda sudah aktif. Begini cara menyiapkannya.',
            'intro': f'{B} sudah siap, dan uji coba gratis 7 hari Anda sudah dimulai. Tiga langkah menuju pesanan pertama Anda:',
            'intro_paid': f'{B} sudah siap, dan paket Anda sudah aktif. Tiga langkah menuju pesanan pertama Anda:',
            'cards': [
                ('Tambahkan menu atau produk Anda', 'Foto menu Anda dan Sellio akan mengisi itemnya, atau tambahkan satu per satu.'),
                ('Cetak kode QR Anda', 'Pelanggan memindai, memesan, dan membayar dari meja mereka atau di kasir Anda.'),
                ('Tambahkan staf Anda', 'Beri setiap orang akun sendiri, dari kasir hingga dapur.'),
            ],
            'button': 'Buka Dasbor',
            'note': 'Butuh bantuan untuk memulai? WhatsApp kami di ' + NOWRAP % WHATSAPP + '.',
            'why': 'memulai usaha di Sellio',
        },
        'buyer': {
            'subject': 'Selamat datang di Sellio, {{name}}!',
            'preheader': 'Temukan toko lokal dan penjual rumahan, lalu pesan dari mereka di satu tempat.',
            'intro': 'Temukan toko lokal dan penjual rumahan, lalu pesan dari mereka, semua di satu tempat.',
            'cards': [
                ('Lihat yang ada di sekitar Anda', 'Makanan, kue, dan kerajinan tangan dari toko dan penjual rumahan di sekitar Anda.'),
                ('Suka dan chat', 'Simpan yang Anda suka di satu tempat, dan chat dengan penjual sebelum membeli.'),
                ('Ambil dengan kode QR Anda', 'Untuk pesanan dari penjual rumahan, tunjukkan kode QR di ponsel Anda saat mengambil.'),
            ],
            'button': 'Mulai menjelajah',
            'note': 'Ingin berjualan juga? Buka toko gratis kapan saja dari ' + MY_ACCOUNT % 'Akun saya' + '.',
            'why': 'bergabung dengan Sellio',
        },
    },
}


def welcome_card(card, words, text):
    title, body = words
    bg, line = card.get('bg', '#ffffff'), card.get('line', CARD_LINE)
    arrow = (f'<td width="30" align="center" valign="middle" style="width:30px;padding:0 12px 0 0;{text}font-size:20px;line-height:20px;color:{MUTED};">&rarr;</td>'
             if card.get('link') else '<td width="12" style="width:12px;">&nbsp;</td>')
    box = f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{bg}" style="border-collapse:separate;border:1px solid {line};border-radius:18px;background-color:{bg};">
<tr>
<td width="72" valign="middle" style="width:72px;padding:8px 0 8px 6px;"><img src="{SITE}/branding/welcome/step-{card['icon']}.png" width="72" height="73" alt="" style="display:block;border:0;outline:none;"></td>
<td valign="middle" style="padding:14px 4px 14px 4px;">
<p style="margin:0;{text}font-size:16px;line-height:22px;font-weight:800;color:{HEAD_INK};">{title}</p>
<p style="margin:3px 0 0 0;{text}font-size:13.5px;line-height:20px;color:{BODY};">{body}</p>
</td>
{arrow}
</tr>
</table>'''
    if not card.get('link'):
        return f'<div style="margin:0 0 12px 0;">{box}</div>'
    return f'<a href="{card["link"]}" target="_blank" style="display:block;text-decoration:none;margin:0 0 12px 0;">{box}</a>'


def welcome_page(kind, lang='en', paid=False):
    words = WELCOME_TEXT[lang]
    t = words[kind]
    text = f'font-family:{FONT};'
    cards = '\n'.join(welcome_card(c, w, text) for c, w in zip(WELCOME_CARDS[kind], t['cards']))
    intro = t['intro_paid'] if paid and 'intro_paid' in t else t['intro']
    preheader = t['preheader_paid'] if paid and 'preheader_paid' in t else t['preheader']
    h1 = words['h1'].replace('{sellio}', brand_sellio())
    why = words['why'].replace('{why}', t['why'])
    return f'''<!DOCTYPE html>
<html lang="{WELCOME_LANGS[lang]}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>{words['title']}</title>
</head>
<body style="margin:0;padding:0;background-color:{WELCOME_PAGE};{text}-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">{preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{WELCOME_PAGE}" style="background-color:{WELCOME_PAGE};background-image:{WELCOME_GLOW};">
<tr><td align="center" style="padding:32px 14px 40px 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:560px;background-color:#ffffff;border-radius:24px;border-collapse:separate;box-shadow:0 18px 40px -22px rgba(15,23,42,0.35);">
<tr><td style="padding:0;border-radius:24px 24px 0 0;">
<a href="{SITE}" target="_blank" style="text-decoration:none;"><img src="{WELCOME_TOP}" width="560" alt="Sellio" style="display:block;width:100%;max-width:560px;height:auto;border:0;outline:none;border-radius:24px 24px 0 0;"></a>
</td></tr>
<tr><td align="center" style="padding:6px 26px 0 26px;">
<h1 style="margin:0;{text}font-size:26px;line-height:33px;font-weight:800;letter-spacing:-0.3px;color:{HEAD_INK};">{h1}</h1>
<p style="margin:10px 0 0 0;{text}font-size:16px;line-height:24px;color:{BODY};">{intro}</p>
</td></tr>
<tr><td style="padding:22px 20px 0 20px;">
{cards}
</td></tr>
<tr><td align="center" style="padding:14px 20px 0 20px;">
{action({'link': WELCOME_BUTTONS[kind], 'button': t['button']}, text)}
<p style="margin:16px 0 0 0;{text}font-size:13px;line-height:20px;color:{BODY};">{t['note']}</p>
<a href="{PLAY}" target="_blank" style="display:inline-block;margin:16px 0 0 0;text-decoration:none;"><img src="{SITE}/branding/welcome/google-play-{lang}.png" width="168" height="50" alt="{words['play_alt']}" style="display:block;border:0;outline:none;"></a>
</td></tr>
<tr><td style="padding:26px 28px 0 28px;">
<div style="border-top:1px solid {LINE};height:1px;line-height:1px;font-size:1px;">&nbsp;</div>
<p style="margin:22px 0 26px 0;{text}font-size:15px;line-height:24px;color:{BODY};">{words['reply']}<br><br>{words['cheers']}<br><strong style="color:{INK};">{words['team']}</strong></p>
</td></tr>
<tr><td style="padding:16px 28px 22px 28px;border-top:1px solid {LINE};">
<p style="margin:0;{text}font-size:11px;line-height:18px;color:{MUTED};text-align:center;">{why}<br>{words['sent']}<br>{words['help']} <a href="mailto:{SUPPORT}" style="color:{FOOTER_LINK};text-decoration:none;">{SUPPORT}</a></p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
'''


# "Sellio has a new app" (Alvin, 16 Dec 2026): one email to every account, so Android users move
# from the first app (com.base6985959ce9aaceadb8b7cc41.app, Base44's package) to SELLIO PTE. LTD.'s
# own listing, sg.sellio.app. The look Alvin chose ("Just that striped awning and stall, with the
# old app moving to the new one on the counter and follow by the Google's badge"): the welcome
# email's stall with the move on its counter (branding/new-app/top.png, rendered as welcome/top.png
# was), one line of words under it for mail apps that show no pictures until asked, with Sellio in
# the brand's gradient, Google's badge and the footer. The picture and the badge both go to the new
# listing. No Google trademark line (Alvin: "too wordy"; Google asks for it only where there's
# room). The new-app-email function sends it, from supabase/functions/new-app-email/email.ts
# (written here); {{email}} is filled in when it's sent.
PLAY_NEW = PLAY
NEW_APP_DIR = f'{SITE}/branding/new-app'
NEW_APP_OUT = ROOT / 'supabase' / 'functions' / 'new-app-email' / 'email.ts'
NEW_APP_TEXT = {
    'en': {
        'subject': 'Sellio has a new app on Google Play',
        'alt': 'Sellio has a new app on Google Play',
        'h1': '{sellio} has a new app',
        # Its last words stay together: on a wide screen "app." was left alone on a line.
        'line': 'Same Sellio, same account. Install it, sign in, then ' + NOWRAP % 'delete the old app.',
        'why': 'You’re getting this because you have a Sellio account with {{email}}.',
    },
}


# "Sellio" in the brand's gradient in every headline, the welcome emails' too (Alvin, 16 Dec
# 2026): the app's own (.join-stall-brand in index.css: #fb923c, #e0449a at 55%, #8b5cf6). Mail
# apps can't be relied on to draw gradient text (Gmail's support for background-clip is partial,
# and a miss would leave the word invisible), so each letter takes the gradient's colour at its
# middle: the same in every mail app.
BRAND_STOPS = [(0.0, (0xfb, 0x92, 0x3c)), (0.55, (0xe0, 0x44, 0x9a)), (1.0, (0x8b, 0x5c, 0xf6))]
SELLIO_ADVANCES = [0.63, 0.58, 0.27, 0.27, 0.27, 0.60]   # each letter's width in a bold sans, in em


def brand_colour(t):
    for (a, ca), (b, cb) in zip(BRAND_STOPS, BRAND_STOPS[1:]):
        if t <= b:
            f = (t - a) / (b - a)
            return '#' + ''.join(f'{round(x + (y - x) * f):02x}' for x, y in zip(ca, cb))
    return '#%02x%02x%02x' % BRAND_STOPS[-1][1]


def brand_sellio():
    total, left, letters = sum(SELLIO_ADVANCES), 0.0, []
    for letter, width in zip('Sellio', SELLIO_ADVANCES):
        letters.append(f'<span style="color:{brand_colour((left + width / 2) / total)};">{letter}</span>')
        left += width
    return ''.join(letters)


def new_app_page(lang='en'):
    words, t = WELCOME_TEXT[lang], NEW_APP_TEXT[lang]
    text = f'font-family:{FONT};'
    h1 = t['h1'].replace('{sellio}', brand_sellio())
    return f'''<!DOCTYPE html>
<html lang="{WELCOME_LANGS[lang]}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>{t['subject']}</title>
</head>
<body style="margin:0;padding:0;background-color:{WELCOME_PAGE};{text}-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">{plain(t['line'])}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{WELCOME_PAGE}" style="background-color:{WELCOME_PAGE};background-image:{WELCOME_GLOW};">
<tr><td align="center" style="padding:32px 14px 40px 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:560px;background-color:#ffffff;border-radius:24px;border-collapse:separate;box-shadow:0 18px 40px -22px rgba(15,23,42,0.35);">
<tr><td style="padding:0;border-radius:24px 24px 0 0;">
<a href="{PLAY_NEW}" target="_blank" style="text-decoration:none;"><img src="{NEW_APP_DIR}/top.png" width="560" alt="{t['alt']}" style="display:block;width:100%;max-width:560px;height:auto;border:0;outline:none;border-radius:24px 24px 0 0;{text}font-size:18px;font-weight:700;color:{HEAD_INK};"></a>
</td></tr>
<tr><td align="center" style="padding:6px 26px 0 26px;">
<h1 style="margin:0;{text}font-size:26px;line-height:33px;font-weight:800;letter-spacing:-0.3px;color:{HEAD_INK};">{h1}</h1>
<p style="margin:10px 0 0 0;{text}font-size:16px;line-height:24px;color:{BODY};">{t['line']}</p>
</td></tr>
<tr><td align="center" style="padding:22px 20px 30px 20px;">
<a href="{PLAY_NEW}" target="_blank" style="display:inline-block;text-decoration:none;"><img src="{SITE}/branding/welcome/google-play-{lang}.png" width="202" height="60" alt="{words['play_alt']}" style="display:block;border:0;outline:none;"></a>
</td></tr>
<tr><td style="padding:16px 28px 22px 28px;border-top:1px solid {LINE};">
<p style="margin:0;{text}font-size:11px;line-height:18px;color:{MUTED};text-align:center;">{t['why']}<br>{words['sent']}<br>{words['help']} <a href="mailto:{SUPPORT}" style="color:{FOOTER_LINK};text-decoration:none;">{SUPPORT}</a></p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
'''


def plain(fragment):
    """A piece of the welcome email's HTML as plain text: a link becomes "words (address)"."""
    text = re.sub(r'<a [^>]*href="([^"]+)"[^>]*>(.*?)</a>', lambda m: f'{m.group(2)} ({m.group(1)})', fragment)
    text = re.sub(r'<br\s*/?>', '\n', text)
    return html.unescape(re.sub(r'<[^>]+>', '', text))


def welcome_text(kind, lang='en', paid=False):
    """The welcome email's plain-text part: the same words, for mail apps that show no HTML."""
    words = WELCOME_TEXT[lang]
    t = words[kind]
    intro = t['intro_paid'] if paid and 'intro_paid' in t else t['intro']
    colon, space = ('：', '') if lang == 'zh' else (': ', ' ')   # 中文: full-width, no space after
    lines = [plain(words['h1'].replace('{sellio}', 'Sellio')), '', plain(intro), '']
    for n, (card, (title, body)) in enumerate(zip(WELCOME_CARDS[kind], t['cards']), start=1):
        lines.append(f'{n}. {plain(title)}')
        lines.append(f'   {plain(body)}')
        # The share card's words already have the shop's link.
        if card.get('link') and '{{shop_link_text}}' not in plain(body):
            lines.append(f"   {card['link']}")
        lines.append('')
    lines += [f"{plain(t['button'])}{colon}{WELCOME_BUTTONS[kind]}", '', plain(t['note']), '',
              f"{plain(words['play_alt'])}{colon}{PLAY}", '', plain(words['reply']), '',
              plain(words['cheers']), plain(words['team']), '', '--',
              plain(words['why'].replace('{why}', t['why'])), plain(words['sent']),
              f"{plain(words['help'])}{space}{SUPPORT}"]
    return '\n'.join(lines) + '\n'


def write_welcome():
    """public/branding/welcome/emails.json: each welcome email's subject, HTML and plain text, by
    kind and language (a business paying from the start: "-paid"). {{name}}, {{email}}, {{shop}},
    {{shop_link}} and {{shop_link_text}} are filled in when one is sent."""
    emails = {}
    for lang in WELCOME_TEXT:
        for kind in WELCOME_CARDS:
            for paid in ((False, True) if kind == 'business' else (False,)):
                emails[f"{kind}-{lang}{'-paid' if paid else ''}"] = {
                    'subject': WELCOME_TEXT[lang][kind]['subject'],
                    'html': welcome_page(kind, lang, paid),
                    'text': welcome_text(kind, lang, paid),
                }
    WELCOME_DIR.mkdir(parents=True, exist_ok=True)
    WELCOME_OUT.write_text(json.dumps(emails, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print('wrote', WELCOME_OUT.relative_to(ROOT), '-', len(emails), 'welcome emails')


def new_app_text(lang='en'):
    """The new-app email's plain-text part: the same words, for mail apps that show no HTML."""
    words, t = WELCOME_TEXT[lang], NEW_APP_TEXT[lang]
    colon, space = ('：', '') if lang == 'zh' else (': ', ' ')
    lines = [plain(t['h1'].replace('{sellio}', 'Sellio')), '', plain(t['line']), '',
             f"{plain(words['play_alt'])}{colon}{PLAY_NEW}", '', '--', plain(t['why']),
             plain(words['sent']), f"{plain(words['help'])}{space}{SUPPORT}"]
    return '\n'.join(lines) + '\n'


def write_new_app():
    """supabase/functions/new-app-email/email.ts: the new-app email's subject, HTML and plain text,
    by language, deployed with the function so the email sent is the one tested. {{email}} is
    filled in when it's sent. Its picture is public/branding/new-app/top.png, on the website."""
    emails = {lang: {'subject': t['subject'], 'html': new_app_page(lang), 'text': new_app_text(lang)}
              for lang, t in NEW_APP_TEXT.items()}
    NEW_APP_OUT.parent.mkdir(parents=True, exist_ok=True)
    NEW_APP_OUT.write_text(
        '// Written by scripts/email-templates.py (write_new_app): change the words there, not here.\n'
        'export const EMAILS: Record<string, { subject: string; html: string; text: string }> = '
        + json.dumps(emails, ensure_ascii=False, indent=1) + ';\n', encoding='utf-8')
    print('wrote', NEW_APP_OUT.relative_to(ROOT), '-', len(emails), 'new-app email(s)')


# Admin → Announcements (Alvin, 17 Dec 2026): an announcement that goes by email, from
# supabase/functions/announce-email/email.ts (written here). The welcome emails' look: the stall on
# the card's top edge, "Offers & news" over the admin's title, their message, the orange button
# to the page it opens, and the footer with the unsubscribe link (also in the List-Unsubscribe
# header). In English. Filled in when it's sent: {{title}}, {{message}}, {{button_link}},
# {{unsubscribe_link}} and {{email}}.
ANNOUNCE_OUT = ROOT / 'supabase' / 'functions' / 'announce-email' / 'email.ts'
ANNOUNCE_TEXT = {
    'eyebrow': 'Offers &amp; news',
    'button': 'Open Sellio',
    'why': 'You’re getting this because you have a Sellio account with {{email}} and Offers &amp; news is on.',
    'stop': 'Don’t want these?',
    'unsubscribe': 'Unsubscribe',
}


def announce_page():
    words, t = WELCOME_TEXT['en'], ANNOUNCE_TEXT
    text = f'font-family:{FONT};'
    unsubscribe = f'<a href="{{{{unsubscribe_link}}}}" target="_blank" style="color:{FOOTER_LINK};text-decoration:underline;">{t['unsubscribe']}</a>'
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>{{{{title}}}}</title>
</head>
<body style="margin:0;padding:0;background-color:{WELCOME_PAGE};{text}-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">{{{{message}}}}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{WELCOME_PAGE}" style="background-color:{WELCOME_PAGE};background-image:{WELCOME_GLOW};">
<tr><td align="center" style="padding:32px 14px 40px 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:560px;background-color:#ffffff;border-radius:24px;border-collapse:separate;box-shadow:0 18px 40px -22px rgba(15,23,42,0.35);">
<tr><td style="padding:0;border-radius:24px 24px 0 0;">
<a href="{{{{button_link}}}}" target="_blank" style="text-decoration:none;"><img src="{WELCOME_TOP}" width="560" alt="Sellio" style="display:block;width:100%;max-width:560px;height:auto;border:0;outline:none;border-radius:24px 24px 0 0;{text}font-size:18px;font-weight:700;color:{HEAD_INK};"></a>
</td></tr>
<tr><td align="center" style="padding:6px 26px 0 26px;">
<p style="margin:0 0 8px 0;{text}font-size:12px;line-height:16px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:{BAR_SOLID};">{t['eyebrow']}</p>
<h1 style="margin:0;{text}font-size:26px;line-height:33px;font-weight:800;letter-spacing:-0.3px;color:{HEAD_INK};">{{{{title}}}}</h1>
<p style="margin:10px 0 0 0;{text}font-size:16px;line-height:24px;color:{BODY};">{{{{message}}}}</p>
</td></tr>
<tr><td align="center" style="padding:22px 20px 32px 20px;">
{action({'link': '{{button_link}}', 'button': t['button']}, text)}
</td></tr>
<tr><td style="padding:16px 28px 22px 28px;border-top:1px solid {LINE};">
<p style="margin:0;{text}font-size:11px;line-height:18px;color:{MUTED};text-align:center;">{t['why']}<br>{t['stop']} {unsubscribe}<br>{words['sent']}<br>{words['help']} <a href="mailto:{SUPPORT}" style="color:{FOOTER_LINK};text-decoration:none;">{SUPPORT}</a></p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
'''


def announce_text():
    """The announcement email's plain-text part: the same words, for mail apps that show no HTML."""
    words, t = WELCOME_TEXT['en'], ANNOUNCE_TEXT
    lines = ['{{title}}', '', '{{message}}', '', f"{plain(t['button'])}: {{{{button_link}}}}", '', '--',
             plain(t['why']), f"{plain(t['stop'])} {plain(t['unsubscribe'])}: {{{{unsubscribe_link}}}}",
             plain(words['sent']), f"{plain(words['help'])} {SUPPORT}"]
    return '\n'.join(lines) + '\n'


def write_announce():
    """supabase/functions/announce-email/email.ts: the announcement email's subject, HTML and plain
    text, deployed with the function so the email sent is the one tested."""
    email = {'subject': '{{title}}', 'html': announce_page(), 'text': announce_text()}
    ANNOUNCE_OUT.parent.mkdir(parents=True, exist_ok=True)
    ANNOUNCE_OUT.write_text(
        '// Written by scripts/email-templates.py (write_announce): change the words there, not here.\n'
        'export const EMAIL: { subject: string; html: string; text: string } = '
        + json.dumps(email, ensure_ascii=False, indent=1) + ';\n', encoding='utf-8')
    print('wrote', ANNOUNCE_OUT.relative_to(ROOT), '- the announcement email')


def main():
    write_welcome()
    write_new_app()
    write_announce()
    OUT.mkdir(parents=True, exist_ok=True)
    keep = {t['file'] for t in TEMPLATES} | {t['file'].replace('.html', '.subject.txt') for t in TEMPLATES}
    for old in [*OUT.glob('*.html'), *OUT.glob('*.subject.txt')]:
        if old.name not in keep:
            old.unlink()
            print('removed', old.relative_to(ROOT))
    for t in TEMPLATES:
        body, subject = page(t), t['subject']
        if 'login_code' in t:
            body = by_redirect(page(t['login_code']), body)
            subject = by_redirect(t['login_code']['subject'], subject)
        (OUT / t['file']).write_text(body, encoding='utf-8')
        (OUT / t['file'].replace('.html', '.subject.txt')).write_text(subject + '\n', encoding='utf-8')
        print('wrote', (OUT / t['file']).relative_to(ROOT), '-', t['dashboard'], '-', subject)


if __name__ == '__main__':
    main()
