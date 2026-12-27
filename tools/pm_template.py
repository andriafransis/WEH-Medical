from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.utils import get_column_letter

GRAPHITE='1E2227'; AMBER='B45309'; TAG='FFC72C'; INFO='EEF0F3'; LINE='D6DBE0'; NOTE='5D6B7E'
FONT='Arial'
thin=Side(style='thin', color=LINE)
B=Border(left=thin,right=thin,top=thin,bottom=thin)
MAXR=3000

def header(ws, cols):
    ws.sheet_view.rightToLeft=True
    ws.sheet_view.zoomScale=110
    for i,(title,width,kind) in enumerate(cols,1):
        c=ws.cell(row=1,column=i,value=title)
        fill = AMBER if kind=='req' else ('4A515B' if kind=='info' else GRAPHITE)
        c.fill=PatternFill('solid',fgColor=fill)
        c.font=Font(name=FONT,bold=True,color='FFFFFF',size=11)
        c.alignment=Alignment(horizontal='center',vertical='center',wrap_text=True)
        c.border=B
        ws.column_dimensions[get_column_letter(i)].width=width
    ws.row_dimensions[1].height=42
    ws.freeze_panes='B2'
    ws.auto_filter.ref=f"A1:{get_column_letter(len(cols))}{MAXR}"

def body_styles(ws, cols, rows=MAXR):
    for i,(title,width,kind) in enumerate(cols,1):
        for r in range(2, 2+rows-1):
            c=ws.cell(row=r,column=i)
            c.border=B
            c.alignment=Alignment(horizontal='center' if kind in ('req','code','small') else 'right',vertical='center',wrap_text=kind=='text')
            if kind=='info':
                c.fill=PatternFill('solid',fgColor=INFO); c.font=Font(name=FONT,color=NOTE,size=10)
            elif i==1:
                c.font=Font(name='Consolas',bold=True,size=11,color=GRAPHITE); c.fill=PatternFill('solid',fgColor='FFF6D6')
            else:
                c.font=Font(name=FONT,size=11)
            c.number_format='@'

wb=Workbook()
# ---------------- plans ----------------
ws=wb.active; ws.title='خطط الصيانة'
P=[('رقم ECN *\nECN',18,'code'),('اسم الجهاز\n(للعرض بس)',30,'info'),('الموديل\n(للعرض بس)',18,'info'),('الفرع\n(للعرض بس)',10,'info'),('المكان\n(للعرض بس)',22,'info'),
   ('التكرار *\nFrequency',16,'req'),('الشهور\nMonths',18,'small'),('يوم الاستحقاق\n1 - 28',14,'small'),('الشركة المنفذة\nProvider',22,'text'),('ملاحظات\nNotes',30,'text'),('الخطة شغالة\nActive',13,'small')]
header(ws,P); body_styles(ws,P)
dv=DataValidation(type='list',formula1='"سنوي,نصف سنوي,كل 4 شهور,ربع سنوي,شهور محددة"',allow_blank=True,showErrorMessage=True,
    errorTitle='التكرار',error='اختار من القائمة: سنوي، نصف سنوي، كل 4 شهور، ربع سنوي، شهور محددة',promptTitle='التكرار',prompt='اختار من القائمة. سيبها فاضية لو الجهاز ملوش خطة.',showInputMessage=True)
dv.add(f'F2:F{MAXR}'); ws.add_data_validation(dv)
dv=DataValidation(type='whole',operator='between',formula1='1',formula2='28',allow_blank=True,showErrorMessage=True,error='اكتب رقم من 1 لـ 28',errorTitle='يوم الاستحقاق')
dv.add(f'H2:H{MAXR}'); ws.add_data_validation(dv)
dv=DataValidation(type='list',formula1='"نعم,لا"',allow_blank=True)
dv.add(f'K2:K{MAXR}'); ws.add_data_validation(dv)
gm=DataValidation(type='custom',formula1='TRUE',allow_blank=True,showInputMessage=True,promptTitle='الشهور',prompt='أرقام الشهور بفاصلة، زي 1,7\nللسنوي ونص السنوي وغيرهم: كفاية أول شهر.\nلـ "شهور محددة": اكتبهم كلهم.')
gm.add(f'G2:G{MAXR}'); ws.add_data_validation(gm)
ex=['WEH-TH-0001','جهاز مثال','—','TH','—','نصف سنوي','1,7','15','شركة الصيانة','صف مثال — امسحه','نعم']
for i,v in enumerate(ex,1):
    c=ws.cell(row=2,column=i,value=v); c.font=Font(name='Consolas' if i==1 else FONT,italic=True,color='98A2B3',size=11,bold=i==1)

# ---------------- records ----------------
ws=wb.create_sheet('سجل الصيانات')
R=[('رقم ECN *\nECN',18,'code'),('اسم الجهاز\n(للعرض بس)',30,'info'),('الفرع\n(للعرض بس)',10,'info'),('شهر الصيانة\nYYYY-MM',14,'small'),
   ('تاريخ التنفيذ *\nYYYY-MM-DD',16,'req'),('الحالة *\nStatus',13,'req'),('نفّذها\nPerformed by',22,'text'),('ملاحظات\nNotes',34,'text')]
header(ws,R); body_styles(ws,R)
dv=DataValidation(type='list',formula1='"تمت,اتلغت"',allow_blank=True,showErrorMessage=True,error='اختار: تمت أو اتلغت',errorTitle='الحالة')
dv.add(f'F2:F{MAXR}'); ws.add_data_validation(dv)
for col,msg in (('D','شهر الصيانة المخطط، زي 2026-07. لو فاضي بيتحسب من تاريخ التنفيذ.'),('E','تاريخ عمل الصيانة فعلاً، زي 2026-07-20. مينفعش يبقى في المستقبل.')):
    d=DataValidation(type='custom',formula1='TRUE',allow_blank=True,showInputMessage=True,promptTitle='',prompt=msg); d.add(f'{col}2:{col}{MAXR}'); ws.add_data_validation(d)
ex=['WEH-TH-0001','جهاز مثال','TH','2026-01','2026-01-18','تمت','م. عمرو','صف مثال — امسحه']
for i,v in enumerate(ex,1):
    c=ws.cell(row=2,column=i,value=v); c.font=Font(name='Consolas' if i==1 else FONT,italic=True,color='98A2B3',size=11,bold=i==1)

# ---------------- instructions ----------------
ws=wb.create_sheet('تعليمات')
ws.sheet_view.rightToLeft=True; ws.sheet_view.showGridLines=False
ws.column_dimensions['A'].width=3; ws.column_dimensions['B'].width=26; ws.column_dimensions['C'].width=80
ws.merge_cells('B2:C2'); c=ws['B2']; c.value='WEH-MEMS — استيراد الصيانة الوقائية من Excel'
c.font=Font(name=FONT,bold=True,size=18,color='FFFFFF'); c.fill=PatternFill('solid',fgColor=GRAPHITE); c.alignment=Alignment(vertical='center',indent=1); ws.row_dimensions[2].height=44
ws.merge_cells('B3:C3'); c=ws['B3']; c.value='املا الشيت ده وارفعه من شاشة الصيانة الوقائية ← Excel ← رفع الشيت. البرنامج بيراجع كل صف قبل الحفظ.'
c.font=Font(name=FONT,size=11,color=NOTE); c.alignment=Alignment(vertical='center',indent=1,wrap_text=True); ws.row_dimensions[3].height=30
rows=[
 ('sec','شيت "خطط الصيانة"'),
 ('رقم ECN','لازم يكون رقم جهاز موجود في البرنامج. الخانات الرمادي (اسم الجهاز، الموديل، الفرع، المكان) للعرض بس ومبتتقراش.'),
 ('التكرار','سنوي · نصف سنوي · كل 4 شهور · ربع سنوي · شهور محددة. لو سبتها فاضية الصف بيتجاهل (الجهاز ملوش خطة).'),
 ('الشهور','أرقام بفاصلة زي 1,7 أو أسماء زي يناير، يوليو. للتكرار العادي كفاية أول شهر والباقي بيتحسب لوحده. لـ "شهور محددة" اكتبهم كلهم.'),
 ('يوم الاستحقاق','رقم من 1 لـ 28. لو فاضي، الصيانة مستحقة لحد آخر الشهر.'),
 ('الخطة شغالة','نعم أو لا. "لا" بيوقف الخطة من غير ما يمسح تاريخ الجهاز.'),
 ('sec','شيت "سجل الصيانات"'),
 ('الاستخدام','لتسجيل صيانات اتعملت (حتى القديمة) مرة واحدة بدل جهاز جهاز.'),
 ('شهر الصيانة','الشهر المخطط زي 2026-07. لو فاضي بيتحسب من تاريخ التنفيذ.'),
 ('تاريخ التنفيذ','إجباري، زي 2026-07-20، ومينفعش يكون في المستقبل.'),
 ('الحالة','تمت أو اتلغت. الصفوف اللي من غير تاريخ وحالة بتتجاهل (لسه متعملتش).'),
 ('sec','التصدير والرجوع تاني'),
 ('1','من شاشة الصيانة الوقائية ← Excel ← "شيت بأجهزتك وخططك": بينزل الشيت ده متعبي بكل أجهزتك وخططها وصيانات السنة.'),
 ('2','عدّل اللي انت عايزه في Excel: خطط جديدة، تعديل شهور، تسجيل صيانات اتعملت.'),
 ('3','ارفعه تاني. الصفوف اللي متغيرتش بتتعدّى ("زي ما هي")، والجديد بس اللي بيتحفظ.'),
 ('sec','ملاحظات'),
 ('الصلاحيات','الخطط محتاجة صلاحية "خطط الصيانة الوقائية"، والسجل محتاج "تسجيل الصيانة الوقائية". الأجهزة اللي برة فروعك أو أقسامك بتترفض.'),
 ('الصيانة المسجلة','صيانة اتسجلت قبل كده مقفولة؛ تعديلها من الشيت محتاج صلاحية اعتماد.'),
 ('صف المثال','الصف الرمادي اللي مكتوب فيه "صف مثال" بيتجاهل؛ تقدر تمسحه.'),
]
r=5
for k,v in rows:
    if k=='sec':
        r+=1
        ws.merge_cells(f'B{r}:C{r}'); c=ws.cell(row=r,column=2,value=v)
        c.font=Font(name=FONT,bold=True,size=13,color=GRAPHITE); c.fill=PatternFill('solid',fgColor=TAG); c.alignment=Alignment(vertical='center',indent=1)
        ws.row_dimensions[r].height=26
    else:
        a=ws.cell(row=r,column=2,value=k); b=ws.cell(row=r,column=3,value=v)
        a.font=Font(name=FONT,bold=True,size=11,color=AMBER); b.font=Font(name=FONT,size=11)
        for x in (a,b): x.alignment=Alignment(vertical='top',wrap_text=True,indent=1); x.border=Border(bottom=Side(style='thin',color='EEF0F3'))
        ws.row_dimensions[r].height=max(22, 17*(1+len(v)//85))
    r+=1
wb.active=0
wb.save('WEH-MEMS-PM-Template.xlsx')
print('ok')
