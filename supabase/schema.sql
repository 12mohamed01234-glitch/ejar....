-- ==============================================================================
-- MEFTAH MISR — SUPABASE COMPLETE DATABASE SCHEMA
-- Project: https://kaajbwzqamhaqvusiivm.supabase.co
-- Generated for: Meftah Misr Real Estate & Escrow Rental Platform
-- ==============================================================================

-- 1. PROFILES & USERS TABLE
CREATE TABLE IF NOT EXISTS public.profiles (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('landlord', 'tenant')) DEFAULT 'tenant',
  photo_url TEXT,
  is_landlord_verified BOOLEAN NOT NULL DEFAULT false,
  is_tenant_verified BOOLEAN NOT NULL DEFAULT false,
  national_id_number TEXT,
  national_id_front_url TEXT,
  national_id_back_url TEXT,
  ownership_doc_url TEXT,
  selfie_photo_url TEXT,
  kyc_status TEXT NOT NULL CHECK (kyc_status IN ('unverified', 'pending_review', 'verified', 'rejected')) DEFAULT 'unverified',
  kyc_review_note TEXT,
  kyc_ocr_summary JSONB,
  facial_liveness_verified BOOLEAN NOT NULL DEFAULT false,
  facial_match_score NUMERIC DEFAULT 0,
  is_admin BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Idempotent column upgrades for pre-existing `profiles` tables
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS selfie_photo_url TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS kyc_status TEXT NOT NULL DEFAULT 'unverified';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS kyc_review_note TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS kyc_ocr_summary JSONB;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS facial_liveness_verified BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS facial_match_score NUMERIC DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT false;

-- Helper function MUST be created before any RLS policy references it
CREATE OR REPLACE FUNCTION public.is_admin_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()::text
      AND is_admin = true
  );
$$;

-- 2. APARTMENTS & PROPERTIES TABLE
CREATE TABLE IF NOT EXISTS public.apartments (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  owner_display_name TEXT NOT NULL DEFAULT '',
  owner_phone TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL CHECK (category IN ('family_apartment', 'student_housing', 'hotel_room', 'industrial_factory', 'whole_house')) DEFAULT 'family_apartment',
  billing_mode TEXT NOT NULL CHECK (billing_mode IN ('monthly_only', 'daily_or_monthly')) DEFAULT 'monthly_only',
  monthly_rent_egp NUMERIC NOT NULL DEFAULT 1000,
  daily_rate_egp NUMERIC NOT NULL DEFAULT 0,
  student_beds_count INTEGER NOT NULL DEFAULT 0,
  student_price_per_bed_egp NUMERIC NOT NULL DEFAULT 0,
  governorate TEXT NOT NULL DEFAULT 'القاهرة',
  district TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION NOT NULL DEFAULT 30.0444,
  lng DOUBLE PRECISION NOT NULL DEFAULT 31.2357,
  bedrooms INTEGER NOT NULL DEFAULT 1,
  bathrooms INTEGER NOT NULL DEFAULT 1,
  area_sqm NUMERIC NOT NULL DEFAULT 50,
  furnishing TEXT NOT NULL CHECK (furnishing IN ('furnished', 'semi_furnished', 'unfurnished')) DEFAULT 'furnished',
  image_url TEXT,
  image_key TEXT DEFAULT 'zamalek_nile',
  has_virtual_tour BOOLEAN NOT NULL DEFAULT false,
  virtual_tour_url TEXT,
  panorama_360_key TEXT DEFAULT 'none',
  verification_status TEXT NOT NULL CHECK (verification_status IN ('pending_review', 'verified', 'rejected')) DEFAULT 'verified',
  availability_status TEXT NOT NULL CHECK (availability_status IN ('available', 'reserved', 'rented')) DEFAULT 'available',
  commission_rate_pct NUMERIC NOT NULL DEFAULT 10,
  amenities TEXT[] DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. BOOKINGS TABLE (Escrow & Rental Bookings)
CREATE TABLE IF NOT EXISTS public.bookings (
  id TEXT PRIMARY KEY,
  apartment_id TEXT NOT NULL REFERENCES public.apartments(id) ON DELETE CASCADE,
  apartment_title TEXT NOT NULL DEFAULT '',
  tenant_id TEXT NOT NULL,
  tenant_name TEXT NOT NULL DEFAULT '',
  tenant_phone TEXT NOT NULL DEFAULT '',
  landlord_id TEXT NOT NULL,
  rental_unit TEXT NOT NULL CHECK (rental_unit IN ('month', 'day', 'student_bed')) DEFAULT 'month',
  units_count INTEGER NOT NULL DEFAULT 1,
  beds_booked INTEGER NOT NULL DEFAULT 0,
  total_rent_egp NUMERIC NOT NULL DEFAULT 0,
  escrow_amount_egp NUMERIC NOT NULL DEFAULT 0,
  commission_amount_egp NUMERIC NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('pending_approval', 'awaiting_payment', 'escrow_paid', 'completed', 'cancelled')) DEFAULT 'escrow_paid',
  payment_method TEXT NOT NULL DEFAULT 'card_meeza',
  reference_number TEXT NOT NULL DEFAULT '',
  start_date DATE,
  end_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. WALLETS TABLE (User Financial Balance & Escrow)
CREATE TABLE IF NOT EXISTS public.wallets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE,
  balance_egp NUMERIC NOT NULL DEFAULT 0,
  locked_escrow_egp NUMERIC NOT NULL DEFAULT 0,
  total_deposited_egp NUMERIC NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. WALLET TRANSACTIONS TABLE (Deposits, Receipts, Deductions)
CREATE TABLE IF NOT EXISTS public.wallet_transactions (
  id TEXT PRIMARY KEY,
  wallet_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('deposit', 'booking_deduction', 'booking_escrow_hold', 'refund', 'bonus')) DEFAULT 'deposit',
  amount_egp NUMERIC NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT '',
  payment_method TEXT DEFAULT 'instapay',
  reference_number TEXT,
  receipt_screenshot_url TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending_confirmation', 'confirmed', 'rejected')) DEFAULT 'confirmed',
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ENABLE ROW LEVEL SECURITY (RLS)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.apartments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;

-- POLICIES: Secure RLS — protect sensitive PII in `profiles` (owner or admin only)
DROP POLICY IF EXISTS "Public profiles read" ON public.profiles;
DROP POLICY IF EXISTS "Users and admins read own or managed profiles" ON public.profiles;
CREATE POLICY "Users and admins read own or managed profiles" ON public.profiles
  FOR SELECT USING (
    auth.uid()::text = id
    OR public.is_admin_user()
    OR id IN ('__platform_settings__', '__banned_users__')
  );
DROP POLICY IF EXISTS "Public profiles write" ON public.profiles;
DROP POLICY IF EXISTS "Authenticated users manage own profile" ON public.profiles;
CREATE POLICY "Authenticated users manage own profile" ON public.profiles
  FOR ALL USING (auth.uid()::text = id) WITH CHECK (auth.uid()::text = id);
DROP POLICY IF EXISTS "Admins manage all profiles" ON public.profiles;
CREATE POLICY "Admins manage all profiles" ON public.profiles
  FOR ALL USING (public.is_admin_user()) WITH CHECK (public.is_admin_user());

-- Safe public view (non-PII fields only: excludes email, phone, national_id, KYC URLs)
DROP VIEW IF EXISTS public.public_profiles;
CREATE VIEW public.public_profiles AS
SELECT
  id,
  display_name,
  role,
  photo_url,
  is_landlord_verified,
  is_tenant_verified,
  created_at,
  kyc_status,
  is_admin
FROM public.profiles;

GRANT SELECT ON public.public_profiles TO anon, authenticated;

DROP POLICY IF EXISTS "Public apartments read" ON public.apartments;
CREATE POLICY "Public apartments read" ON public.apartments FOR SELECT USING (true);
DROP POLICY IF EXISTS "Public apartments write" ON public.apartments;
DROP POLICY IF EXISTS "Authenticated owners manage own apartments" ON public.apartments;
CREATE POLICY "Authenticated owners manage own apartments" ON public.apartments
  FOR ALL USING (auth.uid()::text = owner_id) WITH CHECK (auth.uid()::text = owner_id);

DROP POLICY IF EXISTS "Public bookings read" ON public.bookings;
CREATE POLICY "Public bookings read" ON public.bookings FOR SELECT USING (true);
DROP POLICY IF EXISTS "Public bookings write" ON public.bookings;
DROP POLICY IF EXISTS "Authenticated users manage own bookings" ON public.bookings;
CREATE POLICY "Authenticated users manage own bookings" ON public.bookings
  FOR ALL USING (auth.uid()::text = tenant_id OR auth.uid()::text = landlord_id)
  WITH CHECK (auth.uid()::text = tenant_id OR auth.uid()::text = landlord_id);

DROP POLICY IF EXISTS "Public wallets read" ON public.wallets;
DROP POLICY IF EXISTS "Public wallets write" ON public.wallets;
DROP POLICY IF EXISTS "Authenticated users read own wallet" ON public.wallets;
DROP POLICY IF EXISTS "Authenticated users manage own wallet" ON public.wallets;
DROP POLICY IF EXISTS "Admins manage all wallets" ON public.wallets;
CREATE POLICY "Authenticated users read own wallet" ON public.wallets
  FOR SELECT USING (auth.uid()::text = user_id OR public.is_admin_user());
CREATE POLICY "Authenticated users manage own wallet" ON public.wallets
  FOR ALL USING (auth.uid()::text = user_id) WITH CHECK (auth.uid()::text = user_id);
CREATE POLICY "Admins manage all wallets" ON public.wallets
  FOR ALL USING (public.is_admin_user()) WITH CHECK (public.is_admin_user());

DROP POLICY IF EXISTS "Public transactions read" ON public.wallet_transactions;
DROP POLICY IF EXISTS "Public transactions write" ON public.wallet_transactions;
DROP POLICY IF EXISTS "Authenticated users read own transactions" ON public.wallet_transactions;
DROP POLICY IF EXISTS "Authenticated users manage own transactions" ON public.wallet_transactions;
DROP POLICY IF EXISTS "Admins manage all transactions" ON public.wallet_transactions;
CREATE POLICY "Authenticated users read own transactions" ON public.wallet_transactions
  FOR SELECT USING (auth.uid()::text = user_id OR public.is_admin_user());
CREATE POLICY "Authenticated users manage own transactions" ON public.wallet_transactions
  FOR ALL USING (auth.uid()::text = user_id) WITH CHECK (auth.uid()::text = user_id);
CREATE POLICY "Admins manage all transactions" ON public.wallet_transactions
  FOR ALL USING (public.is_admin_user()) WITH CHECK (public.is_admin_user());

-- INDEXES FOR MAXIMUM QUERY SPEED
CREATE INDEX IF NOT EXISTS idx_apartments_gov ON public.apartments(governorate);
CREATE INDEX IF NOT EXISTS idx_apartments_cat ON public.apartments(category);
CREATE INDEX IF NOT EXISTS idx_apartments_owner ON public.apartments(owner_id);
CREATE INDEX IF NOT EXISTS idx_bookings_tenant ON public.bookings(tenant_id);
CREATE INDEX IF NOT EXISTS idx_bookings_landlord ON public.bookings(landlord_id);
CREATE INDEX IF NOT EXISTS idx_wallets_user ON public.wallets(user_id);
CREATE INDEX IF NOT EXISTS idx_wallet_tx_user ON public.wallet_transactions(user_id);

-- SEED DATA: INITIAL REAL EGYPTIAN APARTMENTS
INSERT INTO public.apartments (
  id, owner_id, owner_display_name, owner_phone, title, description, category, billing_mode,
  monthly_rent_egp, daily_rate_egp, student_beds_count, student_price_per_bed_egp,
  governorate, district, lat, lng, bedrooms, bathrooms, area_sqm, furnishing,
  image_key, has_virtual_tour, panorama_360_key, verification_status, availability_status, commission_rate_pct
) VALUES
(
  'apt_zamalek_01', 'owner_zamalek', 'م. حسام الدين الألفي', '01001122334',
  'شقة نيلية فاخرة في الزمالك — شارع أبو الفدا إطلالة بانورامية',
  'شقة معمارية فريدة تطل مباشرة على النيل بدون حواجب رؤية في قلب الزمالك، مفروشة بالكامل بأثاث كلاسيكي راقٍ ومكيفة مركزياً.',
  'family_apartment', 'monthly_only', 32000, 0, 0, 0,
  'القاهرة', 'الزمالك — شارع أبو الفدا', 30.0626, 31.2197, 3, 2, 210, 'furnished',
  'zamalek_nile', true, 'cairo_nile_360', 'verified', 'available', 10
),
(
  'apt_new_cairo_02', 'owner_new_cairo', 'د. نهى عبد الرحمن', '01122334455',
  'بنتهاوس مودرن بالتجمع الخامس — قرب الجامعة الأمريكية',
  'وحدة معمارية مشمسة بتراس خاص 65 متر في حي اللوتس بالتجمع الخامس، متاحة للإيجار العائلي أو لسكن طلاب الجامعة الأمريكية بتسعير منفصل لكل سرير.',
  'family_apartment', 'monthly_only', 26000, 0, 4, 7000,
  'القاهرة', 'التجمع الخامس — حي اللوتس', 30.0188, 31.4913, 3, 3, 235, 'furnished',
  'new_cairo_penthouse', true, 'new_cairo_penthouse_360', 'verified', 'available', 10
),
(
  'apt_alex_corniche_03', 'owner_alex', 'أ. طارق عبد العليم', '01233445566',
  'شقة أول صف على البحر — كورنيش الإسكندرية ستانلي',
  'شقة بواجهة زجاجية كاملة ترى البحر المفتوح وكوبري ستانلي، مجهزة للتشغيل اليومي والشهري شاملة الأجهزة الذكية والإنترنت فائق السرعة.',
  'family_apartment', 'daily_or_monthly', 19500, 1500, 0, 0,
  'الإسكندرية', 'ستانلي — كورنيش الإسكندرية', 31.2357, 29.9512, 2, 2, 175, 'furnished',
  'alexandria_corniche', false, 'none', 'verified', 'available', 10
),
(
  'apt_sheikh_zayed_04', 'owner_zayed', 'كابتن محمود الشناوي', '01044556677',
  'دوبلكس بحديقة داخلية في الشيخ زايد — بيفرلي هيلز',
  'دوبلكس فاخر دور أرضي وأول مع حديقة مشجرة 120 متر داخل كمبوند بيفرلي هيلز، مدخل خاص وموقف سيارتين مغطى، تشطيب سوبر لوكس.',
  'whole_house', 'monthly_only', 28000, 0, 0, 0,
  'الجيزة', 'الشيخ زايد — بيفرلي هيلز', 30.0384, 30.9782, 4, 3, 260, 'semi_furnished',
  'sheikh_zayed_duplex', false, 'none', 'verified', 'available', 10
),
(
  'apt_maadi_garden_05', 'owner_maadi', 'م. ياسمين سراج الدين', '01555667788',
  'شقة هادئة وسط الأشجار في سرايات المعادي — دجلة',
  'شقة عائلية مشمسة وراقية بالدور الثاني في سرايات المعادي الهادئة، أرضيات باركيه طبيعي وقريبة من المدارس الدولية ونادي المعادي.',
  'family_apartment', 'monthly_only', 22000, 0, 0, 0,
  'القاهرة', 'المعادي — سرايات المعادي', 29.9592, 31.2758, 3, 2, 185, 'furnished',
  'maadi_garden', false, 'none', 'verified', 'available', 10
),
(
  'htl_cairo_suite_11', 'owner_hotel_cairo', 'إدارة أجنحة النيل الفندقية', '01066778899',
  'جناح فندقي تنفيذي مطل على النيل — جاردن سيتي',
  'جناح فندقي مرخص بفرش خمس نجوم وإطلالة مباشرة على النيل، متاح للحجز اليومي السريع أو للإقامة الشهرية التنفيذية شامل الغرف والهاوس كيبنج.',
  'hotel_room', 'daily_or_monthly', 78000, 3800, 0, 0,
  'القاهرة', 'جاردن سيتي — كورنيش النيل', 30.0365, 31.2312, 1, 1, 68, 'furnished',
  'hotel_cairo_suite', true, 'hotel_suite_360', 'verified', 'available', 10
)
ON CONFLICT (id) DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.apartments TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bookings TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.wallets TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.wallet_transactions TO anon, authenticated;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.apartments;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.bookings;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.wallets;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.wallet_transactions;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 6. ENSURE GALLERY COLUMN & STORAGE BUCKETS/POLICIES EXIST
ALTER TABLE public.apartments ADD COLUMN IF NOT EXISTS image_urls TEXT[] DEFAULT '{}';

-- Public bucket for apartment listing photos & videos (max 50MB, allowed image/video MIME only)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'apartments',
  'apartments',
  true,
  52428800,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/avif', 'video/mp4', 'video/webm', 'video/quicktime']
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = 52428800,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/avif', 'video/mp4', 'video/webm', 'video/quicktime'];

-- Public bucket for user avatars (max 5MB, allowed image MIME only)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'avatars',
  'avatars',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/avif']
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/avif'];

-- PRIVATE bucket for sensitive KYC documents (National ID, Selfie, Title Deed, Payment Proofs)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'kyc-documents',
  'kyc-documents',
  false,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/avif', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/avif', 'application/pdf'];

-- Drop legacy wide-open policy
DROP POLICY IF EXISTS "Public Upload Apartments" ON storage.objects;
DROP POLICY IF EXISTS "Public read apartments and avatars" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated upload apartments and avatars" ON storage.objects;
DROP POLICY IF EXISTS "Owner or admin update apartments and avatars" ON storage.objects;
DROP POLICY IF EXISTS "Owner or admin delete apartments and avatars" ON storage.objects;
DROP POLICY IF EXISTS "Owner or admin read private kyc" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated upload private kyc" ON storage.objects;
DROP POLICY IF EXISTS "Owner or admin modify private kyc" ON storage.objects;
DROP POLICY IF EXISTS "Owner or admin delete private kyc" ON storage.objects;

-- A) Public read for apartment photos & avatars; authenticated upload; ONLY owner or admin can update/delete
CREATE POLICY "Public read apartments and avatars" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id IN ('apartments', 'avatars'));

CREATE POLICY "Authenticated upload apartments and avatars" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id IN ('apartments', 'avatars'));

CREATE POLICY "Owner or admin update apartments and avatars" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id IN ('apartments', 'avatars') AND (owner = auth.uid() OR public.is_admin_user()))
  WITH CHECK (bucket_id IN ('apartments', 'avatars') AND (owner = auth.uid() OR public.is_admin_user()));

CREATE POLICY "Owner or admin delete apartments and avatars" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id IN ('apartments', 'avatars') AND (owner = auth.uid() OR public.is_admin_user()));

-- B) Strict Private KYC bucket policies: ONLY owner or admin can read, update, or delete
CREATE POLICY "Owner or admin read private kyc" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'kyc-documents' AND (owner = auth.uid() OR public.is_admin_user()));

CREATE POLICY "Authenticated upload private kyc" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'kyc-documents');

CREATE POLICY "Owner or admin modify private kyc" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'kyc-documents' AND (owner = auth.uid() OR public.is_admin_user()))
  WITH CHECK (bucket_id = 'kyc-documents' AND (owner = auth.uid() OR public.is_admin_user()));

CREATE POLICY "Owner or admin delete private kyc" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'kyc-documents' AND (owner = auth.uid() OR public.is_admin_user()));

-- 7. PAYMENTS / TRANSACTIONS LOG TABLE (Proof, Reference Code, & Settlement Tracking)
CREATE TABLE IF NOT EXISTS public.payments (
  id TEXT PRIMARY KEY,
  reference_code TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  user_display_name TEXT NOT NULL DEFAULT '',
  landlord_id TEXT NOT NULL DEFAULT '',
  landlord_display_name TEXT NOT NULL DEFAULT '',
  apartment_id TEXT NOT NULL,
  apartment_title TEXT NOT NULL DEFAULT '',
  booking_id TEXT,
  amount_egp NUMERIC NOT NULL DEFAULT 0,
  total_rent_egp NUMERIC NOT NULL DEFAULT 0,
  landlord_remaining_egp NUMERIC NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'instapay',
  channel_mode TEXT NOT NULL CHECK (channel_mode IN ('paymob_live', 'manual_transfer', 'wallet_balance', 'booking_request')) DEFAULT 'manual_transfer',
  status TEXT NOT NULL CHECK (status IN ('pending_verification', 'pending_approval', 'confirmed', 'rejected', 'settled')) DEFAULT 'pending_verification',
  booking_status TEXT NOT NULL CHECK (booking_status IN ('pending_approval', 'pending_verification', 'escrow_paid', 'completed', 'cancelled')) DEFAULT 'pending_verification',
  proof_url TEXT,
  payer_reference_note TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public payments read" ON public.payments;
DROP POLICY IF EXISTS "Public payments write" ON public.payments;
DROP POLICY IF EXISTS "Public payments insert" ON public.payments;
DROP POLICY IF EXISTS "Public payments update" ON public.payments;
CREATE POLICY "Public payments read" ON public.payments FOR SELECT USING (true);
CREATE POLICY "Public payments insert" ON public.payments FOR INSERT WITH CHECK (true);
CREATE POLICY "Public payments update" ON public.payments FOR UPDATE USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.payments TO anon, authenticated;

CREATE INDEX IF NOT EXISTS idx_payments_user ON public.payments(user_id);
CREATE INDEX IF NOT EXISTS idx_payments_landlord ON public.payments(landlord_id);
CREATE INDEX IF NOT EXISTS idx_payments_apt ON public.payments(apartment_id);
CREATE INDEX IF NOT EXISTS idx_payments_ref ON public.payments(reference_code);

-- 8. SECURE ADMIN ROLE VIA SUPABASE AUTH / RLS (No hardcoded frontend passwords)
-- (`is_admin` column and `public.is_admin_user()` helper are already created at the top before RLS policies)

-- Prevent clients from self-promoting to is_admin = true via REST upsert/update
CREATE OR REPLACE FUNCTION public.prevent_client_admin_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  -- Allow service_role or direct SQL dashboard migrations; block regular anon/authenticated users from setting is_admin=true
  IF current_setting('role', true) IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.is_admin := false;
    ELSIF TG_OP = 'UPDATE' AND NEW.is_admin IS DISTINCT FROM OLD.is_admin THEN
      NEW.is_admin := OLD.is_admin;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_client_admin_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_client_admin_escalation
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_client_admin_escalation();

-- Allow verified Supabase Auth admins to manage apartments, bookings & payments under RLS
DROP POLICY IF EXISTS "Admins manage all apartments" ON public.apartments;
CREATE POLICY "Admins manage all apartments" ON public.apartments
  FOR ALL USING (public.is_admin_user()) WITH CHECK (public.is_admin_user());

DROP POLICY IF EXISTS "Admins manage all bookings" ON public.bookings;
CREATE POLICY "Admins manage all bookings" ON public.bookings
  FOR ALL USING (public.is_admin_user()) WITH CHECK (public.is_admin_user());

DROP POLICY IF EXISTS "Admins manage all payments" ON public.payments;
CREATE POLICY "Admins manage all payments" ON public.payments
  FOR ALL USING (public.is_admin_user()) WITH CHECK (public.is_admin_user());

-- 9. SERVER-SIDE INTEGRITY TRIGGERS FOR BOOKINGS & PAYMENTS (DOUBLE-SIDED COMMISSION)
-- Helper: resolves live admin commission rate R% from __platform_settings__ by category,
-- falling back to apartment.commission_rate_pct or 10%.
CREATE OR REPLACE FUNCTION public.resolve_effective_commission_pct(
  p_category TEXT,
  p_apt_rate NUMERIC
)
RETURNS NUMERIC
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  settings_raw TEXT;
  settings_json JSONB;
  cat_key TEXT;
  resolved_rate NUMERIC;
BEGIN
  SELECT ownership_doc_url INTO settings_raw
  FROM public.profiles
  WHERE id = '__platform_settings__'
  LIMIT 1;

  IF settings_raw IS NOT NULL AND left(trim(settings_raw), 1) = '{' THEN
    BEGIN
      settings_json := settings_raw::jsonb;
      cat_key := CASE p_category
        WHEN 'family_apartment' THEN 'familyApartmentCommissionPct'
        WHEN 'whole_house' THEN 'wholeHouseCommissionPct'
        WHEN 'hotel_room' THEN 'hotelRoomCommissionPct'
        WHEN 'industrial_factory' THEN 'industrialFactoryCommissionPct'
        WHEN 'student_housing' THEN 'studentHousingCommissionPct'
        ELSE 'commissionRatePct'
      END;

      resolved_rate := COALESCE(
        NULLIF(settings_json ->> cat_key, '')::NUMERIC,
        NULLIF(settings_json ->> 'commissionRatePct', '')::NUMERIC
      );
      IF resolved_rate IS NOT NULL AND resolved_rate >= 0 AND resolved_rate <= 50 THEN
        RETURN ROUND(resolved_rate);
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- ignore malformed JSON and fall back to apartment rate
    END;
  END IF;

  RETURN GREATEST(0, LEAST(50, ROUND(COALESCE(p_apt_rate, 10))));
END;
$$;

-- Enforces monthly-only for non-hotels & recalculates Double-Sided Commission (2 * R%) from live admin settings / apartments
CREATE OR REPLACE FUNCTION public.verify_booking_amounts_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  apt_cat TEXT;
  apt_monthly NUMERIC;
  apt_daily NUMERIC;
  apt_bed NUMERIC;
  apt_rate NUMERIC;
  effective_rate NUMERIC;
  unit_price NUMERIC;
  tenant_fee NUMERIC;
  landlord_fee NUMERIC;
  expected_online_total NUMERIC;
BEGIN
  SELECT category, monthly_rent_egp, daily_rate_egp, student_price_per_bed_egp, commission_rate_pct
  INTO apt_cat, apt_monthly, apt_daily, apt_bed, apt_rate
  FROM public.apartments
  WHERE id = NEW.apartment_id;

  IF FOUND THEN
    IF apt_cat <> 'hotel_room' AND NEW.rental_unit = 'day' THEN
      NEW.rental_unit := 'month';
    END IF;

    IF NEW.rental_unit = 'day' AND apt_cat = 'hotel_room' AND apt_daily > 0 THEN
      unit_price := apt_daily;
    ELSIF NEW.rental_unit = 'student_bed' AND apt_bed > 0 THEN
      unit_price := apt_bed * GREATEST(1, COALESCE(NEW.beds_booked, 1));
    ELSE
      unit_price := apt_monthly;
    END IF;

    effective_rate := public.resolve_effective_commission_pct(apt_cat, apt_rate);
    tenant_fee := ROUND(unit_price * (effective_rate / 100.0));
    landlord_fee := ROUND(unit_price * (effective_rate / 100.0));
    expected_online_total := tenant_fee + landlord_fee;

    NEW.total_rent_egp := unit_price;
    IF expected_online_total > 0 AND COALESCE(NEW.escrow_amount_egp, 0) < expected_online_total THEN
      NEW.escrow_amount_egp := expected_online_total;
      NEW.commission_amount_egp := expected_online_total;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_verify_booking_amounts ON public.bookings;
CREATE TRIGGER trg_verify_booking_amounts
  BEFORE INSERT ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.verify_booking_amounts_before_insert();

CREATE OR REPLACE FUNCTION public.verify_payment_amounts_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  apt_cat TEXT;
  apt_monthly NUMERIC;
  apt_daily NUMERIC;
  apt_bed NUMERIC;
  apt_rate NUMERIC;
  effective_rate NUMERIC;
  base_rent NUMERIC;
  tenant_fee NUMERIC;
  landlord_fee NUMERIC;
  expected_online_total NUMERIC;
  expected_landlord_remaining NUMERIC;
BEGIN
  IF NEW.channel_mode = 'booking_request' OR COALESCE(NEW.is_demo, false) = true THEN
    RETURN NEW;
  END IF;

  SELECT category, monthly_rent_egp, daily_rate_egp, student_price_per_bed_egp, commission_rate_pct
  INTO apt_cat, apt_monthly, apt_daily, apt_bed, apt_rate
  FROM public.apartments
  WHERE id = NEW.apartment_id;

  IF FOUND THEN
    -- Respect daily rate for hotels and per-bed rate for student housing if total_rent_egp matches
    IF apt_cat = 'hotel_room' AND apt_daily > 0 AND ABS(COALESCE(NEW.total_rent_egp, 0) - apt_daily) <= 5 THEN
      base_rent := apt_daily;
    ELSIF apt_cat = 'student_housing' AND apt_bed > 0 AND COALESCE(NEW.total_rent_egp, 0) >= apt_bed AND COALESCE(NEW.total_rent_egp, 0) <= apt_monthly THEN
      base_rent := NEW.total_rent_egp;
    ELSE
      base_rent := apt_monthly;
    END IF;

    IF base_rent > 0 THEN
      effective_rate := public.resolve_effective_commission_pct(apt_cat, apt_rate);
      tenant_fee := ROUND(base_rent * (effective_rate / 100.0));
      landlord_fee := ROUND(base_rent * (effective_rate / 100.0));
      expected_online_total := tenant_fee + landlord_fee;
      expected_landlord_remaining := GREATEST(0, base_rent - landlord_fee);

      IF expected_online_total > 0 AND (COALESCE(NEW.amount_egp, 0) <= 0 OR NEW.amount_egp < expected_online_total - 2) THEN
        NEW.amount_egp := expected_online_total;
      END IF;
      NEW.landlord_remaining_egp := expected_landlord_remaining;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_verify_payment_amounts ON public.payments;
CREATE TRIGGER trg_verify_payment_amounts
  BEFORE INSERT ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.verify_payment_amounts_before_insert();

-- 10. ELECTRONIC LEASE CONTRACTS TABLE & RLS
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.electronic_contracts (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL UNIQUE,
  contract_reference TEXT NOT NULL,
  apartment_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  landlord_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_signatures', 'signed_by_both')),
  tenant_signed_at TIMESTAMPTZ,
  landlord_signed_at TIMESTAMPTZ,
  contract_payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.electronic_contracts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Parties and admins view contracts" ON public.electronic_contracts;
CREATE POLICY "Parties and admins view contracts" ON public.electronic_contracts
  FOR SELECT USING (
    auth.uid()::text = tenant_id
    OR auth.uid()::text = landlord_id
    OR public.is_admin_user()
  );

DROP POLICY IF EXISTS "Parties create contracts" ON public.electronic_contracts;
CREATE POLICY "Parties create contracts" ON public.electronic_contracts
  FOR INSERT WITH CHECK (
    auth.uid()::text = tenant_id
    OR auth.uid()::text = landlord_id
    OR public.is_admin_user()
  );

DROP POLICY IF EXISTS "Parties update contracts" ON public.electronic_contracts;
CREATE POLICY "Parties update contracts" ON public.electronic_contracts
  FOR UPDATE USING (
    auth.uid()::text = tenant_id
    OR auth.uid()::text = landlord_id
    OR public.is_admin_user()
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.electronic_contracts TO anon, authenticated;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.payments;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.electronic_contracts;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
