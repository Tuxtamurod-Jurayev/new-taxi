# Yagona Taxi — Onlayn Taksi Buyurtma Platformasi

Yagona backend, yagona kirish tizimi va 3 ta foydalanuvchi roli (**Mijoz**, **Haydovchi**, **Administrator**) bilan ishlaydigan real-time taksi platformasi.

## Arxitektura
- **`apps/api`**: NestJS + TypeScript + REST API + WebSocket (`Socket.IO`) + SQLite (`node:sqlite` lokal ishga tushirish uchun).
- **`apps/web`**: React 19 + TypeScript + Vite + Tailwind CSS + Framer Motion + Leaflet Map + Lucide Icons.
- **`database/schema.sql`**: Ishlab chiqarish (production) uchun to'liq **PostgreSQL + PostGIS** sxemasi (17 ta jadval).
- **`docker-compose.yml`**: PostgreSQL (PostGIS) + Redis konteynerlari.

## Ishga tushirish
```bash
npm run dev
```
- Web interfeys: `http://localhost:5173`
- Backend API: `http://localhost:3001`

## Testlarni ishga tushirish
```bash
npm test
```

## Demo hisoblar (parol: `123456`)
- **Mijoz**: `+998901000002`
- **Haydovchi + Mijoz (ko'p rolli)**: `+998901000003`
- **Haydovchi 2**: `+998901000004`
- **Administrator**: `+998901000001`
