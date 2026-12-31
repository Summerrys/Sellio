# Bahasa Indonesia for Sellio's owner app: glossary

The owner app's Indonesian (the `*.json` files here, one per group of screens) uses these words,
so a screen never says one thing in one place and another elsewhere. Claude drafts every phrase
from this list; a native speaker signs off each group before it goes live (`LIVE_GROUPS` in
`src/lib/appText.js`). The buyers' store page has its own dictionary
(`src/lib/LanguageContext.jsx`) in the same words.

Style: polite and plain, as Indonesian apps write. "Anda" for "you"; buttons are short verbs
(Simpan, Lanjut). Indonesian words, not Malay ones: ponsel (not telefon bimbit), Didukung oleh
(not Dikuasakan oleh), kata sandi (not kata laluan). Sellio, plan names (Starter, Growth, Pro),
QRIS, PayNow, DuitNow, Stripe, Google and WhatsApp stay as they are. Rupiah is written Rp38.000.

| English | Bahasa Indonesia |
|---|---|
| order (a buyer's) | pesanan |
| Orders (the screen) | Pesanan |
| Counter (taking orders at the till) | Kasir |
| Kitchen, kitchen screen | Dapur, layar dapur |
| receipt | struk |
| product | produk |
| category | kategori |
| menu | menu |
| stock | stok |
| sold out | habis |
| Settings | Pengaturan |
| Dashboard | Dasbor |
| shop, store | toko |
| store page (what buyers see) | halaman toko |
| home shop (selling from home) | toko rumahan |
| business | usaha |
| owner | pemilik |
| staff, team | staf, tim |
| customer | pelanggan |
| buyer, seller | pembeli, penjual |
| table | meja |
| dine in | makan di tempat |
| takeaway | bawa pulang |
| collection (the buyer collects) | ambil sendiri |
| delivery | pengiriman (dikirim) |
| delivery charge | ongkos kirim |
| free delivery | gratis ongkir |
| collection only, delivery only (a listing) | hanya ambil sendiri, hanya pengiriman |
| pre-order | pre-order |
| payment, pay, paid, unpaid | pembayaran, bayar, lunas, belum lunas |
| cash, card | tunai, kartu |
| payment QR | QR pembayaran |
| tax, discount, service charge | pajak, diskon, biaya layanan |
| total, subtotal | total, subtotal |
| price, quantity | harga, jumlah |
| item(s) | item |
| variant, options, add-ons | varian, pilihan, tambahan |
| report(s), sales, revenue | laporan, penjualan, pendapatan |
| plan, subscription | paket, langganan |
| free trial | uji coba gratis |
| sign in, sign up, sign out | masuk, daftar, keluar |
| account | akun |
| password | kata sandi |
| mobile number | nomor ponsel |
| email, code (a sign-in code) | email, kode |
| name, business name, address | nama, nama usaha, alamat |
| opening hours, open, closed | jam buka, buka, tutup |
| save, save changes | simpan, simpan perubahan |
| cancel, delete, edit, add | batal, hapus, ubah, tambah |
| continue, next, back, done, close | lanjut, berikutnya, kembali, selesai, tutup |
| search | cari |
| upload, photo | unggah, foto |
| loading… | memuat… |
| try again | coba lagi |
| something went wrong | terjadi kesalahan |
| today, yesterday | hari ini, kemarin |
| notifications, alerts | notifikasi |
| Explore, Me, Chats | Jelajahi, Saya, Chat |
| powered by | didukung oleh |
| order statuses: pending, confirmed, preparing, ready, served, completed, cancelled | menunggu, dikonfirmasi, disiapkan, siap, disajikan, selesai, dibatalkan |

## Settled in group 1 (sign-up and onboarding)

| English | Bahasa Indonesia |
| --- | --- |
| Design Store (Dashboard) | Desain Toko |
| Table 3 (a new table's name) | Meja 3 |
| 4 pax | 4 orang |
| neighbourhood, landmark | kawasan, patokan |
| free delivery from | gratis ongkir mulai |
| language (the switch) | Bahasa |
| preview | pratinjau |
| Singapore, Malaysia, Indonesia | Singapura, Malaysia, Indonesia |
| F&B / Cafe / Restaurant, Retail, Service | Makanan & Minuman / Kafe / Restoran, Ritel, Jasa |
| colour sets | Biru Laut, Hijau Hutan, Jingga Senja, Ungu Royal, Merah Beri, Hijau Toska, Langit Nila, Taman Mawar |
| "…, then try again." (error notes) | "…, lalu coba lagi." |
| That phone number is already in use. | Nomor ponsel itu sudah dipakai. |

- A button named in a sentence goes in quotes: “Pertahankan akun saya” membuka kembali akun Anda…
- The verification email is in English, so the sign-up hint names its button in English: Ketuk **Verify my email** di email terbaru dari Sellio.
- Examples are Indonesian in the Indonesian text (Budi Santoso, Sri Wahyuni, Warung Makan Bu Sri, Nasi Goreng Spesial); the English examples are neutral, with no one country's names.
- Plan names (Starter, Growth, Pro), SGD and QR stay as they are.

## Settled in group 2 (Dashboard, Orders, Counter, Kitchen, Products, Settings)

| English | Bahasa Indonesia |
| --- | --- |
| Kitchen Display | Layar Dapur |
| chit (kitchen ticket) | tiket (tiket dapur, tiket pesanan) |
| bill (a table's running bill), settle, settled | tagihan, lunasi, lunas |
| Round 2 (a table's next order) | Pesanan ke-2 |
| New, Accept / Accepted (a shop's order) | Baru, Terima / Diterima |
| out for delivery, delivered | sedang dikirim, terkirim |
| ready for collection, collected | siap diambil, sudah diambil |
| Available, In use, Reserved (a table) | Tersedia, Dipakai, Dipesan |
| Maintenance (a table; the short badge) | Perbaikan (Servis) |
| listing (a home seller's item) | produk |
| featured | unggulan |
| single choice, multiple choice | pilih satu, pilih banyak |
| cost price, compare-at price | harga modal, harga coret |
| track inventory, low stock, stock take | lacak stok, stok menipis, stok opname |
| invoice, billing, past due | tagihan, penagihan, lewat jatuh tempo |
| Sellio Explore | Jelajahi Sellio |
| per month, per year (prices) | per bulan, per tahun (S$18/bln, /thn) |
| time zones | WIB, Indonesia Barat (UTC+7); WITA, Indonesia Tengah (UTC+8); WIT, Indonesia Timur (UTC+9) |
| dates and times | 14 Nov 2026, Sab, 14.30: day first, Indonesian names, the 24-hour clock with a dot (`src/lib/appDates.js`) |
| the phone's Settings for Sellio (Android's own words) | Pengaturan; Aplikasi → Sellio → Izin; Kamera, Perangkat di sekitar, Lokasi, Notifikasi; Izinkan |
| Open Settings, Not now | Buka Pengaturan, Nanti saja |
| signed out (Sellio ended the sign-in) | Anda sudah keluar dari akun |
| cart | keranjang |
| role, permission, default role (User Management) | peran, izin, peran bawaan |
| Sellio's own roles: Owner, Admin, Manager, Cashier, Waiter, Chef, Kitchen Staff, Staff | Pemilik, Admin, Manajer, Kasir, Pelayan, Koki, Staf Dapur, Staf |
| Active, Invited, Suspended (a staff login) | Aktif, Diundang, Ditangguhkan |

- Printed receipts, table bills, kitchen chits and the test print, and new-order alerts, are in the shop's language (15 Nov 2026): Bahasa Indonesia for a shop in Indonesia, English for the others, whatever the person printing picked (`src/lib/printWords.js`; the alerts: `app.order_new_alert`). Printed words stay plain letters a receipt printer has: Struk, Pesanan:, Meja:, Pelanggan:, Pajak, Diskon, TOTAL, Belum dibayar, Dibayar dengan Tunai/QR/Kartu, Terima kasih atas kunjungan Anda!, Didukung oleh Sellio; on the chit MAKAN DI TEMPAT, BAWA PULANG, PENGIRIMAN, AMBIL SENDIRI, CATATAN PESANAN:. An alert reads "Pesanan baru #ORD-000123" / "Meja 5 · Budi · 3 item · Rp55.000".
- The emails Supabase sends (verify, password reset) stay in English (Alvin, 16 Nov 2026).
- The CSV template and exports keep English column names: an import matches its columns by them.
- Sellio's own role names and descriptions are stored in English and shown in each person's language (`src/lib/staffWords.js`); a name the shop typed itself stays as typed.
- Store pages are in English, so a sentence about one quotes its words in English: halamannya menampilkan “Store unavailable”.
- A phrase both groups show has the same Indonesian in both files (`scripts/check-app-text.mjs` checks), so either group can go live first.

## Settled in group 3 (Explore, Me, chat and ratings)

| English | Bahasa Indonesia |
| --- | --- |
| like, liked, unlike (a listing) | suka, disukai, batal suka (as the store page's words) |
| My likes | Produk Disukai |
| My purchases, My listings | Pembelian Saya, Produk Saya |
| Ongoing, Past (purchases) | Berjalan, Riwayat |
| Home seller(s), Merchant(s), Goods, Services | Penjual rumahan, Merchant, Barang, Jasa |
| Fresh finds | Temuan terbaru |
| cart, add to cart, buy now, checkout | keranjang, tambah ke keranjang, beli sekarang, checkout (as the store page's words) |
| delivery fee, delivery included | ongkir, termasuk ongkir |
| Deal options | Opsi transaksi |
| listed (a listing, 5 min ago) | diunggah |
| rating, rate, stars | penilaian, beri nilai, bintang |
| star words: Terrible, Not good, Okay, Good, Great | Sangat buruk, Kurang baik, Cukup, Baik, Sangat baik |
| comment, report | komentar, laporkan |
| archive, archived | arsipkan, diarsipkan |
| Buying, Selling (the chat lists) | Pembelian, Penjualan (Selling is the Settings tab's word too) |
| Online, Last seen …, Seen | Online, Terakhir dilihat …, Dibaca |
| Buyer, Seller | Pembeli, Penjual |

- The group's screens name it, `useAppText('explore')`: English until `explore` is in `LIVE_GROUPS`, but in a preview. Pieces other screens share (the loading shapes, "Did you mean", the share sheet, the rating parts) take the screen's own t, so a store page still never loads the app's words.
- What Sellio's database says to people (a `raise … hint`) is a phrase too: each file that calls it lists them word for word (`DATABASE_SAYS` in `lib/likes.js`, `lib/ratings.js`, `lib/chat.js`, `lib/purchases.js`), and the screen shows them through its t.
- The buyer's canned chat questions go in the buyer's language: they are sent as they read on screen.
- The store page's own dictionary still says "Me › My likes" in its Indonesian; once this group is live it should say "Saya › Produk Disukai".
