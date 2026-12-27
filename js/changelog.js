// What's new in each version. Newest first. The id must change with every release
// (YYYY-MM-DD, add a letter for a second release on the same day: 2026-12-27b).
export const RELEASES = [
  {
    id: '2026-12-27b',
    title_ar: 'الصيانة الوقائية من Excel',
    title_en: 'Preventive maintenance from Excel',
    items_ar: [
      'من شاشة الصيانة الوقائية ← Excel: نزّل شيت فيه كل أجهزتك وخططها وصيانات السنة.',
      'عدّل في Excel: خطط جديدة، شهور، شركة الصيانة، وسجّل الصيانات اللي اتعملت حتى القديمة.',
      'ارفعه تاني: البرنامج بيراجع كل صف ويوريك الأخطاء، والصفوف اللي متغيرتش بتتعدّى.',
      'الشيت منسّق وفيه قوايم اختيار وتعليمات بالعربي.',
    ],
    items_en: [
      'Preventive maintenance → Excel: download a sheet with all your devices, their plans and this year\'s visits.',
      'Edit in Excel: new plans, months, provider, and record visits that were done, even old ones.',
      'Upload it back: every row is checked, problems are shown, unchanged rows are skipped.',
      'The sheet is formatted, with drop-down lists and instructions.',
    ],
  },
  {
    id: '2026-12-27',
    title_ar: 'صلاحيات تفصيلية لكل مستخدم وتصميم جديد',
    title_en: 'Detailed permissions for every user and a new design',
    items_ar: [
      'صلاحيات تفصيلية: كل مستخدم بقى ليه قائمة صلاحيات بالظبط (18 صلاحية في 5 مجموعات).',
      'مدة للحساب: الحساب يقف لوحده بعد التاريخ اللي تحدده.',
      'لوحة تحكم جديدة: جاهزية الأجهزة، اتجاه الأعطال آخر 6 شهور، وقائمة "يحتاج انتباهك".',
      'شاشة دخول جديدة وتصميم أريح في كل الشاشات.',
      'التحديثات بقت توصل لكل الأجهزة لوحدها، ومعاها إشعار بالجديد.',
    ],
    items_en: [
      'Detailed permissions: every user has an exact permission list (18 permissions in 5 groups).',
      'Account end date: an account stops by itself after the date you set.',
      'New dashboard: equipment readiness, 6-month fault trend and a "needs your attention" list.',
      'New sign-in screen and a calmer design on every screen.',
      'Updates now reach every device by themselves, with a notification about what is new.',
    ],
  },
];
export const CURRENT = RELEASES[0];
