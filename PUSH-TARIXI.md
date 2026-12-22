# YAGONA TAXI — GitHub Push va O‘zgarishlar Tarixi

Ushbu hujjatda `https://github.com/Tuxtamurod-Jurayev/new-taxi.git` (`main` branch) ga shu kungacha qilingan barcha **27 ta commit / push** xronologik tartibda, har birida **nima o‘zgargani** va **nima uchun qilingani** bilan jamlangan.

> **Sana oralig‘i:** `2026-11-27` — `2026-12-22`  
> **Jami commitlar soni:** `27`  
> **Loyiha tarkibi:** Backend API (`apps/api`), Admin Web Panel (`apps/web`), Mijoz Android APK (`apps/customer-android`), Haydovchi Android APK (`apps/driver-android`).

---

## Xronologik jadval (qisqa ko‘rinish)

| # | Commit | Sana (UTC+5) | Qisqa sarlavha | Hajmi |
|---:|---|---|---|---|
| 1 | `a87f141` | 2026-11-27 15:48 | Yagona Taxi TZ 2.0 platforma bazasi | 50 fayl, +14 437 |
| 2 | `ab8fec4` | 2026-11-27 15:57 | `system-ui` shrift va `bold` og‘irligini olib tashlash | 3 fayl, +23 / -22 |
| 3 | `f1ec019` | 2026-11-27 16:12 | Yetib kelish haqida real-time ovozli/push bildirishnoma | 4 fayl, +77 / -2 |
| 4 | `ff7e723` | 2026-11-27 16:30 | Xavfsizlik, idempotency, DB indekslar, CTA narxini olib tashlash | 10 fayl, +244 / -29 |
| 5 | `b49fc50` | 2026-11-27 16:43 | Haydovchi hamyoni, 10% komissiya va avtomatik bloklash | 14 fayl, +1 560 / -17 |
| 6 | `2c62551` | 2026-11-28 15:11 | Sekundma-sekund kutish, mijoz qarzi va admin-only to‘ldirish | 11 fayl, +909 / -194 |
| 7 | `c1cfe05` | 2026-11-29 17:25 | Admin-only Vercel panel, guest API, karta to‘lovi/baholashni olib tashlash | 8 fayl, +289 / -111 |
| 8 | `0428a21` | 2026-11-29 17:32 | Vercel build buyrug‘ini `--prefix apps/web` ga tuzatish | 1 fayl, +2 / -1 |
| 9 | `739f9c5` | 2026-11-29 18:34 | Mijoz Android APK (Capacitor), guest sessiya, eng yaqin haydovchi dispatch | 75 fayl, +6 339 / -15 |
| 10 | `7d5a1e1` | 2026-11-29 18:50 | 3 ta mustaqil ilova, avtomobil katalogi, 10 kunlik haydovchi sessiyasi | 76 fayl, +7 242 / -41 |
| 11 | `6993d5a` | 2026-11-29 19:10 | `Admin9797` auth/lockout, release APK imzolash va build hisoboti | 9 fayl, +360 / -279 |
| 12 | `100ab67` | 2026-11-29 19:25 | `Failed to fetch` tuzatish, geocoding, Yandex uslubidagi UI, branding | 11 fayl, +592 / -82 |
| 13 | `4486e0a` | 2026-11-29 20:29 | Yagona Design System, Smart Dispatcher, GPS anti-spoof, Monitoring/Backup | 13 fayl, +631 / -299 |
| 14 | `e6f9238` | 2026-11-29 20:37 | Mavjud SQLite bazada `Admin9797` va katalog seed qilishni tuzatish | 2 fayl, +6 / -2 |
| 15 | `3293ab3` | 2026-11-30 10:37 | 1254×1254 logo, adaptive/monochrome ikonka, `BrandIntroScreen`, Edge-to-Edge | 89 fayl, +254 / -74 |
| 16 | `e907f01` | 2026-12-19 11:28 | 24/7 Render sozlamasi, yangi tariflar, alohida APK ikonkalari, GPS tuzatishlar | 81 fayl, +346 / -46 |
| 17 | `0e91bc5` | 2026-12-19 11:38 | `render.yaml` ni Free tarifga moslash | 1 fayl, +1 / -7 |
| 18 | `be7f907` | 2026-12-19 11:55 | `vercel.json` da `apps/web` Root Directory qo‘llab-quvvatlovi | 2 fayl, +15 / -3 |
| 19 | `ad0eb40` | 2026-12-19 12:02 | `BUILD-REPORT.txt` ga jonli Render URL va APK hajmlarini kiritish | 1 fayl, +4 / -2 |
| 20 | `4154f17` | 2026-12-19 21:20 | Production `API_BASE` ni jonli Render serverga ulash | 1 fayl, +5 / -1 |
| 21 | `6181cec` | 2026-12-19 21:56 | Admin panel UI, shriftlar va logo birlashtirish | 7 fayl, +89 / -50 |
| 22 | `193aab2` | 2026-12-19 22:38 | Haydovchi login sezgirligi, mijoz bekor qilish/xarita/tariflar, multfilm logo | 44 fayl, +66 / -25 |
| 23 | `9f62cc0` | 2026-12-20 17:58 | Haydovchi xarita yo‘li, kunlik balans, tarif filtri, statik SVG, ovozli xabar | 12 fayl, +688 / -53 |
| 24 | `5e90c7d` | 2026-12-20 18:39 | `stats` 500 xatolik, demo ma’lumotlarni tozalash, qayta ulanish, haqiqiy GPS | 8 fayl, +324 / -126 |
| 25 | `7ee3e68` | 2026-12-20 19:54 | Real tarif mashina rasmlari, 3-tarifli ixcham UI, `react-icons`, checkbox tariflar | 26 fayl, +582 / -233 |
| 26 | `9ecba9d` | 2026-12-22 22:18 | Trip km GPS sync endpoint, UTC idle-wait, yagona modal, chat+call, 3-blok menyu, sodda logo | 48 fayl, +577 / -96 |
| 27 | `7d4758e` | 2026-12-22 23:14 | Ishonchli chat yetkazish, 3D neon APK ikonkasi, Dark-Mode UI va yangi Splash Screen | 51 fayl, +434 / -294 |

---

## Har bir push bo‘yicha batafsil tahlil

### 1. `a87f141` — `2026-11-27 15:48`
**Sarlavha:** `feat: Yagona Taxi TZ 2.0 platforma bazasi`  
**Hajmi:** `50 files changed, 14437 insertions(+)`  
**Nima o‘zgardi:**
- NestJS backend (`apps/api`): auth, admin, orders, driver, cargo, database (SQLite), realtime (`Socket.IO`), geo/OSRM routing, testlar (`taxi.test.ts`).
- React/Vite frontend (`apps/web`): Mijoz, Haydovchi va Admin panellari, xarita (`Leaflet`), chat, yuk tashish (`CargoPanel`), tarjimalar (`uz`/`ru`).
- SQL sxema (`database/schema.sql`), `docker-compose.yml`, `vercel.json`, `scripts/dev.mjs`, `README.md`.

**Nima uchun qilingan:**
- YAGONA TAXI platformasining TZ 2.0 talablarini (60 soniya bepul + pullik kutish, avtomobil yo‘llari bo‘yicha yo‘nalish, `open_trip`, GPS taksometr, haydovchi bilan aloqa va yuk xizmati) yagona tizim sifatida ishga tushirish va Vercel/GitHub ga tayyorlash uchun.

---

### 2. `ab8fec4` — `2026-11-27 15:57`
**Sarlavha:** `style: use system-ui font and remove bold weights across all views`  
**Hajmi:** `3 files changed, 23 insertions(+), 22 deletions(-)`  
**Nima o‘zgardi:**
- `apps/web/src/index.css`, `apps/web/src/App.tsx`, `apps/web/src/components/AdminDashboard.tsx` da barcha shriftlar `system-ui` ga o‘tkazildi va `font-bold` uslublari yengilroq vaznlarga almashtirildi.

**Nima uchun qilingan:**
- Foydalanuvchi talabi bo‘yicha admin va boshqa bo‘limlarda sodda, tekis va ko‘zga qulay tipografikani ta’minlash uchun.

---

### 3. `f1ec019` — `2026-11-27 16:12`
**Sarlavha:** `feat: real-time arrival notification with sound and push for customer`  
**Hajmi:** `4 files changed, 77 insertions(+), 2 deletions(-)`  
**Nima o‘zgardi:**
- Haydovchi «Yetib keldim» bosganda `taxi.gateway.ts` va `orders.service.ts` orqali mijozga real-time bildirishnoma yuborildi (`CustomerDashboard.tsx` da ovozli/ekran xabari bilan).

**Nima uchun qilingan:**
- Avtomashina manzilga yetib kelganida mijoz darhol xabardor bo‘lishi uchun.

---

### 4. `ff7e723` — `2026-11-27 16:30`
**Sarlavha:** `chore: deep security, idempotency, DB index optimization & remove price on CTA`  
**Hajmi:** `10 files changed, 244 insertions(+), 29 deletions(-)`  
**Nima o‘zgardi:**
- `health.controller.ts` (`/api/health`) qo‘shildi, `auth.guard.ts`, `cargo.service.ts`, `orders.service.ts`, `database.service.ts` va `database/schema.sql` ga xavfsizlik tekshiruvlari (IDOR bloklash, idempotency key, DB indekslar) kiritildi.
- Buyurtma berish tugmasidagi (CTA) ortiqcha summa yozuvi olib tashlandi (`CustomerDashboard.tsx`).
- `taxi.test.ts` ga xavfsizlik va chekka holatlar testlari qo‘shildi.

**Nima uchun qilingan:**
- Deep System Optimization talablari bo‘yicha takroriy buyurtma/to‘lovlarni oldini olish, so‘rovlar tezligini oshirish va foydalanuvchi ko‘rsatgan tugmadagi ortiqcha narxni olib tashlash uchun.

---

### 5. `b49fc50` — `2026-11-27 16:43`
**Sarlavha:** `feat: driver wallets, 10% commission ledger, reservation & auto order blocking`  
**Hajmi:** `14 files changed, 1560 insertions(+), 17 deletions(-)`  
**Nima o‘zgardi:**
- `driver_wallets`, `driver_transactions`, `commission_settings`, `order_commissions` jadvallari va `finance` moduli yaratildi.
- Admin panelga `AdminFinancePanel.tsx`, haydovchiga `DriverFinancePanel.tsx` qo‘shildi.

**Nima uchun qilingan:**
- Har bir yakunlangan buyurtmadan avtomatik 10% komissiya yechish, komissiyani oldindan rezerv qilish va balans minimal chegaradan kam bo‘lsa buyurtma qabul qilishni server darajasida bloklash uchun.

---

### 6. `2c62551` — `2026-11-28 15:11`
**Sarlavha:** `feat: second-by-second waiting, customer debt compensation, and admin-only driver topup`  
**Hajmi:** `11 files changed, 909 insertions(+), 194 deletions(-)`  
**Nima o‘zgardi:**
- Kutish vaqtini sekundma-sekund hisoblash (`3 000 so‘m/daq` = `50 so‘m/s`, `4 500 so‘m/daq` = `75 so‘m/s`).
- Haydovchi yetib kelgandan keyin mijoz bekor qilsa qarz yozish va haydovchiga kompensatsiya mexanizmi.
- Haydovchi balansini faqat administrator to‘ldiradigan qoidaga o‘tkazildi.

**Nima uchun qilingan:**
- Aniq moliyaviy hisob-kitob (masalan 81 soniya = 4 050 / 6 075 so‘m), mijoz qarzdorligini keyingi buyurtmada undirish va naqd/balans nazoratini markazlashtirish uchun.

---

### 7. `c1cfe05` — `2026-11-29 17:25`
**Sarlavha:** `feat: admin-only Vercel web panel, guest phone-only order APIs for Android, remove card payment & rating`  
**Hajmi:** `8 files changed, 289 insertions(+), 111 deletions(-)`  
**Nima o‘zgardi:**
- Veb-interfeys (`apps/web`) faqat Admin panel uchun moslashtirildi.
- Mijoz uchun ro‘yxatdan o‘tmasdan buyurtma berish APIlari qo‘shildi.
- Karta bilan to‘lash tugmasi va safar yakunidagi baholash olib tashlandi.

**Nima uchun qilingan:**
- Foydalanuvchi arxitektura qaroriga ko‘ra veb faqat admin uchun Vercel’da turishi, mijoz va haydovchi esa alohida Android APK’da ishlashi uchun.

---

### 8. `0428a21` — `2026-11-29 17:32`
**Sarlavha:** `fix(vercel): use --prefix apps/web instead of --workspace`  
**Hajmi:** `1 file changed, 2 insertions(+), 1 deletion(-)`  
**Nima o‘zgardi:**
- `vercel.json` dagi build buyrug‘i `--workspace=apps/web` dan `--prefix apps/web` ga o‘zgartirildi.

**Nima uchun qilingan:**
- Vercel’da `npm error No workspaces found: --workspace=apps/web` xatosini bartaraf etish uchun.

---

### 9. `739f9c5` — `2026-11-29 18:34`
**Sarlavha:** `feat: customer Android APK app (Capacitor), anonymous guest session, sequential nearest-driver dispatch, smooth car animation`  
**Hajmi:** `75 files changed, 6339 insertions(+), 15 deletions(-)`  
**Nima o‘zgardi:**
- `apps/customer-android` Capacitor Android loyihasi (`uz.yagonataxi.customer`) yaratildi.
- Anonim mehmon sessiyasi (`guest_session`), ketma-ket eng yaqin haydovchiga yuborish (`driver_dispatch`), xaritada silliq mashina animatsiyasi va Splash Screen qo‘shildi.

**Nima uchun qilingan:**
- Mijozlar uchun alohida Android APK ilovasini yaratish va buyurtmani avtomatik eng yaqin haydovchiga birinchi bo‘lib yuborish uchun.

---

### 10. `7d5a1e1` — `2026-11-29 18:50`
**Sarlavha:** `feat: 3 independent apps (Admin web, Yagona Taxi APK, Taxi Haydovchi APK), vehicle catalog, 10-day driver session control`  
**Hajmi:** `76 files changed, 7242 insertions(+), 41 deletions(-)`  
**Nima o‘zgardi:**
- `apps/driver-android` (`uz.yagonataxi.driver`) alohida Android loyihasi yaratildi.
- Avtomobil brendlari, modellari (`Chevrolet` rasmiy + `used_market`), 16 ta rang katalogi (`AdminVehicleCatalogPanel.tsx`) qo‘shildi.
- Haydovchi login-parol yaratish, refresh token va 10 kunlik kirmaslik sessiya nazorati qo‘shildi.

**Nima uchun qilingan:**
- Tizimni 3 ta mustaqil interfeysga ajratish, avtomobil ma’lumotlarini SELECT katalog orqali standartlash va haydovchi kirish xavfsizligini nazorat qilish uchun.

---

### 11. `6993d5a` — `2026-11-29 19:10`
**Sarlavha:** `feat: Admin9797 salted auth & lockout, release APK signing config, signed release builds & report`  
**Hajmi:** `9 files changed, 360 insertions(+), 279 deletions(-)`  
**Nima o‘zgardi:**
- `Admin9797` boshlang‘ich admin akkaunti xeshlangan parol, `must_change_password` va noto‘g‘ri urinishlarda bloklash (`rate-limit lockout`) bilan qo‘shildi.
- Gradle signing konfiguratsiyasi va `YAGONA-TAXI-RELEASE/BUILD-REPORT.txt` yaratildi.
- Haydovchi qo‘shish formasidan majburiy avtomobil hujjati rasmini yuklash olib tashlandi.

**Nima uchun qilingan:**
- Admin panelni xavfsiz login bilan himoyalash va ikkala Android ilovasini imzolangan production release APK ko‘rinishida yig‘ish uchun.

---

### 12. `100ab67` — `2026-11-29 19:25`
**Sarlavha:** `feat: fix Failed to fetch with timeout/retry/error UI, geocoding, Yandex-style Customer UI, Branding settings & signed APKs`  
**Hajmi:** `11 files changed, 592 insertions(+), 82 deletions(-)`  
**Nima o‘zgardi:**
- API so‘rovlariga timeout, retry va o‘zbekcha tushunarli xato xabarlari qo‘shildi.
- Geocoding/manzil qidirish, Bottom Sheet ko‘rinishidagi qulay Mijoz UI va admin branding sozlamalari kiritildi.

**Nima uchun qilingan:**
- Mijoz xaritasida chiqayotgan texnik `Failed to fetch` xatosini bartaraf etish va ilova foydalanish qulayligini oshirish uchun.

---

### 13. `4486e0a` — `2026-11-29 20:29`
**Sarlavha:** `feat: Yagona Taxi Design System UI redesign, Smart Dispatcher, GPS anti-spoof, System Monitoring & Backup, 15/15 TDD tests & signed APKs`  
**Hajmi:** `13 files changed, 631 insertions(+), 299 deletions(-)`  
**Nima o‘zgardi:**
- Yagona dizayn tizimi ranglari (`#FFC107`, `#171717`, `#FFFFFF`, `#F3F4F6`) qo‘llandi.
- Smart Dispatcher, GPS anti-spoof, tizim monitoringi va SQLite backup mexanizmi qo‘shildi; testlar soni 15/15 ga yetdi.

**Nima uchun qilingan:**
- Uchala tizimni vizual birxillashtirish, GPS soxtalashtirishni to‘sish va server barqarorligini admin orqali kuzatish uchun.

---

### 14. `e6f9238` — `2026-11-29 20:37`
**Sarlavha:** `fix(auth): always seed Admin9797 & vehicle catalog on existing SQLite DBs + clear HTML/API error`  
**Hajmi:** `2 files changed, 6 insertions(+), 2 deletions(-)`  
**Nima o‘zgardi:**
- Mavjud SQLite bazada `admin_accounts` bo‘sh bo‘lsa ham `Admin9797` va avtomobil katalogini avtomatik seed qilish qo‘shildi.
- `/api` HTML qaytarsa aniq `VITE_API_URL` xato xabari chiqarildi.

**Nima uchun qilingan:**
- Eski baza bilan ishga tushganda `Admin9797` / `admin1997` kirmay qolish muammosini bartaraf etish uchun.

---

### 15. `3293ab3` — `2026-11-30 10:37`
**Sarlavha:** `feat: integrate Yagona Taxi 1254x1254 logo, adaptive/monochrome icons, BrandIntroScreen, Edge-to-Edge WindowInsets & signed release APKs`  
**Hajmi:** `89 files changed, 254 insertions(+), 74 deletions(-)`  
**Nima o‘zgardi:**
- Foydalanuvchi yuborgan 1254×1254 logo `branding/source/yagona-taxi-logo.png` ga saqlanib, adaptive/monochrome/legacy launcher ikonkalari, favicon va web logolari yaratildi.
- `BrandIntroScreen` tayyorlandi va Android 15+ Edge-to-Edge `WindowInsets` / `adjustResize` muammolari tuzatildi.

**Nima uchun qilingan:**
- Ilova yuqori status bar va pastki navigation bar ostida qolib ketish xatolarini bartaraf etish va yagona brend logotipini integratsiya qilish uchun.

---

### 16. `e907f01` — `2026-12-19 11:28`
**Sarlavha:** `feat: 24/7 render config, updated tariffs (+2000/+3500 min, +1500/km), split APK icons, driver online/GPS fixes & 16/16 TDD tests`  
**Hajmi:** `81 files changed, 346 insertions(+), 46 deletions(-)`  
**Nima o‘zgardi:**
- Tariflar yangilandi: `Standart` (`7 000` minimal / `2 900` so‘m/km), `Komfort` (`9 500` minimal / `3 900` so‘m/km).
- `POST /api/driver/online`, real-time GPS `watchPosition`, soddalashtirilgan haydovchi qo‘shish (`initialBalance: 20000`) va mijoz/haydovchi uchun alohida dumaloq ikonkalar kiritildi.
- `render.yaml` yaratildi va 16/16 test o‘tkazildi.

**Nima uchun qilingan:**
- Dasturni 24/7 ishlash rejimiga (Render) tayyorlash, yangi narxlarni joriy etish va real buyurtmalarni haydovchilarga barqaror uzatish uchun.

---

### 17. `0e91bc5` — `2026-12-19 11:38`
**Sarlavha:** `chore(render): configure render.yaml for free tier deployment`  
**Hajmi:** `1 file changed, 1 insertion(+), 7 deletions(-)`  
**Nima o‘zgardi:**
- `render.yaml` da tarif `plan: free` ga o‘tkazildi va pullik disk sozlamasi olib tashlandi.

**Nima uchun qilingan:**
- Backendni Render’ning bepul (`Free`) tarifida joylashtirish uchun.

---

### 18. `be7f907` — `2026-12-19 11:55`
**Sarlavha:** `fix(vercel): support apps/web root directory in vercel.json`  
**Hajmi:** `2 files changed, 15 insertions(+), 3 deletions(-)`  
**Nima o‘zgardi:**
- `apps/web/vercel.json` yaratildi va ildiz `vercel.json` ikkala rejimda (root yoki `apps/web` Root Directory) ishlaydigan qilib tuzatildi.

**Nima uchun qilingan:**
- Vercel’dagi `/vercel/build/apps/web/apps/web/package.json` (`ENOENT`, exit 254) build xatosini tuzatish uchun.

---

### 19. `ad0eb40` — `2026-12-19 12:02`
**Sarlavha:** `chore: update BUILD-REPORT.txt with live Render API URL and APK sizes`  
**Hajmi:** `1 file changed, 4 insertions(+), 2 deletions(-)`  
**Nima o‘zgardi:**
- `BUILD-REPORT.txt` ga jonli `https://yagona-taxi-api.onrender.com` manzili va yangi imzolangan APK hajmlari yozildi.

**Nima uchun qilingan:**
- UptimeRobot va Render ishga tushgach, production release hujjatini amaldagi holatga moslash uchun.

---

### 20. `4154f17` — `2026-12-19 21:20`
**Sarlavha:** `fix(web): default production API_BASE to live Render backend when VITE_API_URL is unset`  
**Hajmi:** `1 file changed, 5 insertions(+), 1 deletion(-)`  
**Nima o‘zgardi:**
- `apps/web/src/lib/api.ts` da `VITE_API_URL` berilmagan va `localhost` bo‘lmagan muhitda `API_BASE` avtomatik `https://yagona-taxi-api.onrender.com` ga ulanadigan qilindi.

**Nima uchun qilingan:**
- Vercel’dagi Admin panelda `VITE_API_URL` yo‘qligi sababli `Admin9797` / `admin1997` login so‘rovi Vercel’ning o‘ziga ketib qolib, kirish rad etilayotgan muammoni hal qilish uchun.

---

### 21. `6181cec` — `2026-12-19 21:56`
**Sarlavha:** `style(web): optimize admin UI, typography, and unify Yagona Taxi logo`  
**Hajmi:** `7 files changed, 89 insertions(+), 50 deletions(-)`  
**Nima o‘zgardi:**
- Admin panel (`apps/web`) shriftlari `'Inter', 'Manrope', system-ui` va `tabular-nums` ga optimallashtirildi.
- Eski `favicon.svg` o‘chirilib, barcha havolalar `favicon.png` / `yagona-logo.png` ga ulandi.
- Yon menyuga har bir bo‘lim uchun alohida ikonka va mobil gorizontal menyu qo‘shildi.

**Nima uchun qilingan:**
- Admin panel ko‘rinishi, tipografikasi va yagona brend logosini tartibga keltirish uchun.

---

### 22. `193aab2` — `2026-12-19 22:38`
**Sarlavha:** `fix: driver login case-insensitivity, customer cancel/map/tariffs UI, and unified cartoon taxi logo`  
**Hajmi:** `44 files changed, 66 insertions(+), 25 deletions(-)`  
**Nima o‘zgardi:**
- Backend `driverLogin` da `LOWER(username) = LOWER(?)` va `trim()` qo‘shildi; `createDriver` da dublikat login tekshiruvi qo‘shildi; haydovchi login maydoniga `autoCapitalize="none"` qo‘shildi.
- Mijoz xaritadan `+ / -` zoom tugmalari olib tashlandi (`zoomControl: false`), bekor qilish (`cancelled`) dan keyin asosiy ekranga qaytish tuzatildi.
- Tarif kartalaridan `Kutish: ...` va pastki `Boshlang‘ich / 1 km / Bepul` qatori olib tashlandi; Standart/Komfort ikonkalari farqlandi.
- Barcha ilova logolari foydalanuvchi yuborgan multfilm taxi logosiga yangilandi.

**Nima uchun qilingan:**
- Yangi kiritilgan haydovchilar (`Aliyev`/`aliyev`) kira olmaslik muammosini, mijozda buyurtma bekor qilingach ekranda qolib ketish xatosini va skrinshotlardagi UI talablarini bajarish uchun.

---

### 23. `9f62cc0` — `2026-12-20 17:58`
**Sarlavha:** `feat: driver map routing, daily balance, tariff filter, static SVG icons, and customer phone + voice alerts`  
**Hajmi:** `12 files changed, 688 insertions(+), 53 deletions(-)`  
**Nima o‘zgardi:**
- Haydovchi APK ga `DriverMap.tsx` qo‘shildi (qabul qilinganda mijozgacha, safar boshlanganda manzilgacha yo‘nalish chizadi).
- Safar yakunida umumiy summa va **Kunlik balans** ekranda saqlanadigan qilindi; `Profil` da `Barchasi / Standart / Komfort` tarif filtri (`PUT /api/driver/tariff`) qo‘shildi.
- Online Fonts o‘rniga statik jamlangan `lucide-react` SVG ikonkalari (`MIcon.tsx`) o‘rnatildi; Onlayn/Oflayn ikonka qo‘shildi.
- Mijoz APK ga 1-buyurtmada telefon raqami so‘rash, haydovchi kelish yo‘li va ovozli e’lonlar (`Haydovchi yetib keldi`, `Manzilga yetib keldingiz`) qo‘shildi.

**Nima uchun qilingan:**
- Haydovchiga navigatsiyani qulay qilish, ilova ochilganda ikonka nomi chiqib qolishini yo‘qotish, tarif filtri va mijoz ovozli bildirishnomalarini qo‘shish uchun.

---

### 24. `5e90c7d` — `2026-12-20 18:39`
**Sarlavha:** `fix: resolve driver stats 500 error, clean demo data, add reconnect, completed orders, real GPS filter, voice banners, and modern icons`  
**Hajmi:** `8 files changed, 324 insertions(+), 126 deletions(-)`  
**Nima o‘zgardi:**
- `GET /api/driver/stats` dagi noto‘g‘ri SQL ustunlar (`o.trip_final_price`, `o.completed_at`) `trips` jadvali bilan `LEFT JOIN` qilib `t.final_price` va `t.ended_at` ga tuzatildi (`500 Internal server error` bartaraf etildi).
- Demo haydovchi/mijoz/buyurtmalarni seed qilish faqat test rejimiga cheklandi va production’da eski demo yozuvlarni tozalovchi `cleanupDemoData()` qo‘shildi.
- Haydovchi ilovasida `Promise.allSettled`, avtomatik qayta ulanish va `Balans` bo‘limida «Bajarilgan buyurtmalar» qo‘shildi.
- Standart Toshkent (`41.3111, 69.2797`) nuqtasini 50 km dan uzoq mijoz xaritasida chizmaslik filtri, `3s` polling va zamonaviy mashina/tarif SVG ikonkalari qo‘shildi.

**Nima uchun qilingan:**
- Haydovchida `Internal server error` sababli balans `0 so‘m` ko‘rinishi, demo ma’lumotlar qayta chiqib qolishi va haydovchi Toshkentdan kelayotgandek ko‘rinishi xatolarini bartaraf etish uchun.

---

### 25. `7ee3e68` — `2026-12-20 19:54`
**Sarlavha:** `feat: real tariff car images, compact 3-tariff UI, react-icons upgrade, and admin allowed_tariffs checkboxes`  
**Hajmi:** `26 files changed, 582 insertions(+), 233 deletions(-)`  
**Nima o‘zgardi:**
- Haqiqiy avtomobil rasmlari (`standart-car.png`, `komfort-car.png`, `biznes-car.png`) barcha 3 ilovaga qo‘shildi.
- Uchala ilovada `react-icons` (`ri`, `fa6`) ulandi va ranglar kontrasti kuchaytirildi.
- Bazaga `tar_business` va `drivers.allowed_tariffs` qo‘shildi; Admin panelda haydovchi qo‘shish va jadvalda `Standart / Komfort / Biznes` checkboxlari (modelga qarab avto-tanlash bilan) joriy etildi.
- Mijoz APK da ixcham 3 ustunli tarif bloki (`Biznes` tanlanganda «Hozirda Biznes tarifi mavjud emas») yaratildi.

**Nima uchun qilingan:**
- Real ko‘rinishdagi tarif rasmlari, zamonaviy to‘liq ikonka tizimi va avtomobil modeliga qarab ruxsat etilgan tariflarni Admin orqali boshqarish uchun.

---

### 26. `9ecba9d` — `2026-12-22 22:18`
**Sarlavha:** `fix: trip km GPS sync endpoint, idle-wait UTC math, voice alerts, single arrival modal, chat+call, 3-block nav, red cancel, and simple logo`  
**Hajmi:** `48 files changed, 577 insertions(+), 96 deletions(-)`  
**Nima o‘zgardi:**
- Haydovchi GPS sync manzili `404` berayotgan `/api/orders/:id/locations` dan haqiqiy `/api/orders/trips/:tripId/locations/sync` ga o‘tkazildi (hamda backendda eski yo‘l uchun alias qo‘shildi); `idle_wait_seconds` ikki marta qo‘shilishi va UTC vaqt parsing tuzatildi.
- Yangi buyurtma (`Yangi buyurtma keldi`), buyurtma qabul (`Buyurtmangiz qabul qilindi`) va yetib kelish ovozli xabarlari kuchaytirildi.
- `Leaflet | © OpenStreetMap` yozuvi barcha xaritalardan olib tashlandi; takroriy yashil bannerlar bitta modal oynaga birlashtirildi.
- Mijozda qizil/oq bekor qilish tugmasi, haydovchida 3-blokli pastki menyu, bir qatorli yuqori panel (`Kunlik`), o‘zbekcha statuslar (`in_progress` → `Safarda`), jonli Chat+Call va sodda minimalist logo qo‘shildi.

**Nima uchun qilingan:**
- Safarda km hisoblanmay qolayotgan asosiy xatoni tuzatish, ovozli xabarlar, chat/qo‘ng‘iroq va foydalanuvchi yuborgan 6 ta skrinshot bo‘yicha UI tuzatishlarini bajarish uchun.

---

### 27. `7d4758e` — `2026-12-22 23:14`
**Sarlavha:** `feat: reliable chat delivery, 3D neon icon, dark-mode UI redesign, and animated splash screen`  
**Hajmi:** `51 files changed, 434 insertions(+), 294 deletions(-)`  
**Nima o‘zgardi:**
- `emitChatMessage` endi `order:${orderId}`, `user:${customer_user_id}` va `user:${driver_user_id}` uchala xonaga yuboradi; ikkala APK ga `2.5s` chat polling va xato xabarini ko‘rsatish qo‘shildi.
- 6-rasmdagi 3D shisha + oltin neon `.apk` ikonkasi va 7-rasmdagi **«XUSH KELIBSIZ!»** animatsiyali Splash Screen (`0% → 100%`, «Yo‘lingiz bexatar bo‘lsin!») ikkala APK ga integratsiya qilindi.
- Haydovchi va Mijoz APK lari CartoDB Dark Matter xaritalari bilan to‘liq qorong‘i (Dark-Mode) dizayn tizimiga (`#0B1117`, `#151C26`, `#FFC107`) o‘tkazildi; Haydovchi loginida faqat admin bergan login-parol bilan kirish saqlandi.

**Nima uchun qilingan:**
- Mobil tarmoqda xabarlar yetib bormay qolish muammosini bartaraf etish hamda yangi taqdim etilgan UI/Splash/ikonka dizaynini to‘liq joriy qilish uchun.
