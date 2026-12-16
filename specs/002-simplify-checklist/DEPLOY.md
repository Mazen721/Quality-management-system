# نشر منصة الجودة على Vercel — Frontend + Backend

الحالة: **تجهيز فقط**. لا push ولا إنشاء مشاريع Vercel ولا تغيير env إلا بأمر
صريح من مازن بعد ما يشوف النتيجة.

الشكل النهائي:

- مشروع Vercel أول: الـFrontend، الـRoot Directory بتاعه `client`.
- مشروع Vercel ثاني: الـBackend، الـRoot Directory بتاعه `server`، وبيشتغل
  كـServerless Function من `server/api/index.ts` (من غير `listen()` ومن غير
  Socket.io؛ الإشعارات REST + polling كل 30 ثانية).
- قاعدة البيانات: MongoDB Atlas، قاعدة جديدة خاصة بالجودة اسمها
  `mnu_quality`.
- الملفات: Cloudinary (نفس حساب مازن الحالي) **لما المفاتيح تتضاف**، والرفع
  بيروح من المتصفح لـCloudinary مباشرة بتوقيع من السيرفر، فحد الـ4.5MB بتاع
  Vercel Functions ما بيطبقش على الفيديوهات والمستندات الكبيرة.
- **النشر الأول من غير Cloudinary** (قرار مازن 2026-12-16): التطبيق بيشتغل
  والديمو بيفتح من غير أي متغيرات Cloudinary. الرفع بيروح لتخزين مؤقت
  (`/tmp`) على Vercel: الملفات الصغيرة بتترفع لكن ممكن تضيع مع إعادة النشر،
  والملفات الأكبر من 4.5MB مش هتترفع لحد ما المفاتيح تتضاف، وبيظهر خطأ
  عربي واضح بدل ما يحصل crash.

## قبل ما تبدأ

1. لما تيجي تضيف Cloudinary بعدين: **Settings → Security → Allow delivery
   of PDF and ZIP files** لازم تكون مفعّلة، وإلا ملفات PDF المرفوعة مش
   هتتفتح.
2. في Atlas: اعمل Database User جديد للجودة، وNetwork Access على
   `0.0.0.0/0` (لأن Vercel Functions ما لهاش IP ثابت).
3. الأسرار بتتلزق في Vercel بس، مش في الشات ومش في Git.

## الخطوة 1 — مشروع الـBackend على Vercel

- Root Directory: `server`
- الـ`server/vercel.json` الموجود بيظبط install/build (بيبني `@qms/shared`)
  والـrewrites ومهلة الدالة 60 ثانية. ما تغيّرش Build/Install Command يدويًا.
- Environment Variables — **لازمة للنشر الأول** (الأسماء بالظبط، القيم عند
  مازن):

```text
NODE_ENV=production
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>/mnu_quality?retryWrites=true&w=majority
JWT_ACCESS_SECRET=
JWT_REFRESH_SECRET=
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d
CLIENT_URL=https://<frontend-project>.vercel.app
ENABLE_DEMO_LOGIN=true
STORAGE_DRIVER=local
SMTP_ENABLED=false
```

- Environment Variables — **Cloudinary، تتضاف بعدين** لما مازن يجهز المفاتيح
  (وبعدها redeploy للـBackend):

```text
STORAGE_DRIVER=cloudinary
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
CLOUDINARY_FOLDER=mnu-quality
```

ملاحظات:

- `CLIENT_URL` هو أصل الـFrontend بالظبط من غير `/` في الآخر (CORS + كوكي
  الـrefresh). لو لسه ما تعرفش دومين الـFrontend، انشر الـFrontend الأول أو
  ارجع عدّل القيمة واعمل redeploy.
- `ENABLE_DEMO_LOGIN=true` للعرض التجريبي بس؛ اقفلها (`false`) واعمل redeploy
  قبل أي استخدام حقيقي.
- `SMTP_ENABLED=false` لحد ما تتوفر بيانات SMTP؛ الإشعارات داخل النظام
  شغالة من غير إيميل.
- من غير مفاتيح Cloudinary السيرفر بيشتغل عادي على تخزين مؤقت `/tmp`؛
  الرفع الصغير بيعدي وممكن يضيع مع إعادة النشر، والكبير (>4.5MB) بيترفض
  برسالة عربية واضحة. أول ما المفاتيح تتضاف ويتعمل redeploy، الرفع بيبقى
  مباشر ودائم على Cloudinary من غير تغيير كود.
- اختياري لاحقًا للإيميل: `SMTP_HOST`، `SMTP_PORT`، `SMTP_USER`،
  `SMTP_PASS`، `SMTP_FROM` مع `SMTP_ENABLED=true`.

بعد النشر اتأكد:

```text
https://<backend-project>.vercel.app/api/health
```

لازم يرجع `status: ok` و`db: connected`.

## الخطوة 2 — مشروع الـFrontend على Vercel

- Root Directory: `client`
- الـ`client/vercel.json` الموجود بيظبط install/build وSPA rewrite.
- Environment Variable واحدة:

```text
VITE_API_URL=https://<backend-project>.vercel.app/api
```

- مافيش `VITE_SOCKET_URL`؛ اتشالت لأن الإشعارات بقت REST polling.
- بعد ما تعرف دومين الـFrontend النهائي، حدّث `CLIENT_URL` في مشروع
  الـBackend واعمل له redeploy.

## الخطوة 3 — Seed قاعدة الديمو على Atlas

الـseed بيشتغل من جهازك مرة واحدة ضد قاعدة الديمو الجديدة. لو Cloudinary
جاهز، شغّله بيه عشان الملفات التجريبية تتخزن هناك:

```bash
cd server
MONGODB_URI='mongodb+srv://<user>:<password>@<cluster>/mnu_quality?retryWrites=true&w=majority' \
STORAGE_DRIVER=cloudinary \
CLOUDINARY_CLOUD_NAME='<cloud-name>' \
CLOUDINARY_API_KEY='<api-key>' \
CLOUDINARY_API_SECRET='<api-secret>' \
CLOUDINARY_FOLDER='mnu-quality' \
npm run seed
```

لو الـseed اتشغّل قبل Cloudinary (تخزين local على جهازك): النسب والحالات
والبنود هتظهر في الديمو، لكن «عرض الملف» للملفات التجريبية هيرجع خطأ عربي
لأن الملفات مش موجودة على Vercel. بعد إضافة مفاتيح Cloudinary، الحل النظيف
للديمو هو قاعدة جديدة فاضية وإعادة الـseed بـCloudinary (إعادة الـseed على
نفس القاعدة مش هتملأ الخانات المليانة أصلًا).

قواعد أمان مهمة:

- شغّله على قاعدة `mnu_quality` الجديدة الفاضية بس. الـseed نفسه
  idempotent (بيضيف الناقص بس، ما بيمسحش وما بيصفّرش حالات أو ملفات)، لكنه
  بيضيف كليات وحسابات وملفات تجريبية، فما تشغّلهوش على قاعدة شغالة ببيانات
  حقيقية.
- ما تستخدمش `seed:production` للديمو ده.
- حسابات الديمو معروفة وكلمة سرها معروفة من الكود؛ ده مقبول للعرض بس،
  وبعده اقفل `ENABLE_DEMO_LOGIN` وغيّر كلمات السر أو امسح قاعدة الديمو.
- لو شغّلت الـseed مرتين بالغلط: المرة التانية مش هتكرر الكليات ولا
  الملفات (الخانات المليانة بتتساب زي ما هي).

## الخطوة 4 — تحقق بعد النشر (بالترتيب)

1. افتح الـFrontend وسجّل دخول كمركز: صفحة الكليات ونسبة الجامعة ظاهرة.
2. ادخل كلية الآداب: النسبة والبنود الـ13 والحالات ظاهرة.
3. اعتمد بند مستني مراجعة، واطلب تعديل بند تاني بملاحظة.
4. سجّل دخول كمدير كلية: بيفتح على ملف كليته مباشرة، شايف ملاحظة المركز،
   ارفع نسخة جديدة وملف ناقص.
5. قبل Cloudinary: ارفع ملف صغير (هيعدي مؤقتًا) وجرّب ملف أكبر من 4.5MB
   (لازم يظهر خطأ عربي واضح، مش crash). بعد إضافة المفاتيح: ارفع فيديو
   إخلاء MP4 أكبر من 4.5MB (لحد 100MB) ولازم يترفع مباشرة لـCloudinary
   ويتسجل مستني مراجعة.
6. بعد Cloudinary: افتح ملف PDF وفيديو من البنود: PDF بيفتح (لو لأ، راجع
   إعداد Allow delivery of PDF and ZIP) والفيديو بيشتغل من Cloudinary.
7. الجرس: إشعارات الرفع/الاعتماد/طلب التعديل بتوصل بالـpolling خلال
   30 ثانية بالكتير أو عند الرجوع للتاب.
8. المركز يرفع الخطة الاستراتيجية للجامعة مرة واحدة وتظهر في كلية تانية.

## حدود معروفة

- حد الفيديو 100MB والمستند 25MB، وحدود خطة Cloudinary نفسها ممكن تكون
  أقل حسب الحساب؛ لو Cloudinary رفض، الرسالة بتظهر بالعربي.
- توقيع الرفع المباشر بيقيّد الوجهة ونوع التسليم وعدم الكتابة فوق ملف،
  لكنه مش بيقيّد حجم الملف نفسه أثناء الرفع؛ السيرفر بيرفض ويمسح أي ملف
  مخالف بعد الرفع. تقييد الحجم من المصدر محتاج Upload Preset في حساب
  Cloudinary (تحسين لاحق اختياري).
- صفحات التقارير القديمة مخفية من الواجهة، لكن API التقارير وتصدير PDF
  بالـChromium لسه موجودين في الكود ومتجربوش على Vercel؛ ما تعتمدش عليهم
  في النشر ده.
