/* RC3 (1.0.1-rc.1): Arabic for the strings added for the RC2 review (save transactions, failed
   drafts and library saves, the brief update notice, legacy drafts, pinch zoom). */
(() => {
  const add = {
    'This extension code is not valid.': 'رمز التمديد هذا غير صالح.',
    'That code is incomplete. Copy the whole code.': 'الرمز ناقص. انسخ الرمز كاملًا.',
    'This code was already used on this computer.': 'استُخدم هذا الرمز من قبل على هذا الحاسوب.',
    'This code can no longer be used.': 'انتهت مدة استخدام هذا الرمز.',
    'This code is for another computer.': 'هذا الرمز لحاسوب آخر.',
    'Another document was opened before this one could be saved. Nothing was saved.': 'فُتح مستند آخر قبل أن يُحفظ هذا المستند، فلم يُحفظ شيء.',
    'Another document was opened before this one could be signed.': 'فُتح مستند آخر قبل أن يُوقَّع هذا المستند.',
    'The document changed while saving.': 'تغيّر المستند أثناء الحفظ.',
    'The tool was applied to the file. Changes made while it ran are kept as unsaved.': 'طُبّقت الأداة على الملف، وبقيت التغييرات التي أُجريت أثناء عملها غير محفوظة.',
    'A recovery copy was not written': 'لم تُكتب نسخة الاسترداد',
    'Rasm could not write or delete the recovery copy of an open document, so your last changes or your choice not to keep them may not be remembered next time.': 'تعذّر على رسم كتابة نسخة الاسترداد لمستند مفتوح أو حذفها، فقد لا تُستعاد آخر تغييراتك، أو قد لا يُحترم اختيارك عدم الاحتفاظ بها، في المرة القادمة.',
    'Close anyway': 'الإغلاق على أي حال',
    'The project library is not saved': 'مكتبة المشروع غير محفوظة',
    'Your last changes to the project library could not be written to disk. If you leave now they are lost.': 'تعذّرت كتابة آخر تغييراتك في مكتبة المشروع على القرص، وإن خرجت الآن فستضيع.',
    'Leave without them': 'الخروج دونها',
    'Retry': 'إعادة المحاولة',
    'Rasm is installing an update. Open the file again once it restarts.': 'يثبّت رسم تحديثًا الآن. افتح الملف مرة أخرى بعد إعادة تشغيله.',
    'Unsaved changes from an older version of Rasm': 'تغييرات غير محفوظة من إصدار أقدم من رسم',
    'An older version kept unsaved changes for a file with the same size and the same content at its start and end. Rasm cannot confirm they belong to this exact file. Restore them only if this is the file you were working on.': 'احتفظ إصدار أقدم بتغييرات غير محفوظة لملف بالحجم نفسه وبالمحتوى نفسه في أوله وآخره. ولا يستطيع رسم التأكد من أنها تخص هذا الملف بعينه، فلا تستعدها إلا إن كان هذا هو الملف الذي كنت تعمل عليه.',
    'Open without them': 'الفتح دونها',
    'Restore them': 'استعادتها',
    'Release notes': 'ملاحظات الإصدار',
    'Wait until the current task finishes, then choose Merge again.': 'انتظر حتى تنتهي المهمة الجارية، ثم اختر «دمج» مرة أخرى.',
  };
  for (const k in add) if (!(k in AR)) AR[k] = add[k];
  ARP.push(
    [/^Saved a copy\. (.+) still has its unsaved changes\.$/, 'حُفظت نسخة، وما زالت التغييرات في «$1» غير محفوظة.'],
    [/^Could not discard the changes to (.+?): (.+) They are still kept\.$/, (m, a, b) => 'تعذّر تجاهل التغييرات في «' + a + '»: ' + (AR[b] || b) + ' وما زالت محفوظة.'],
    [/^The recovery copy of (.+) could not be written\. Its changes are kept while Rasm is open: save them\.$/, 'تعذّرت كتابة نسخة الاسترداد لـ«$1». تبقى تغييراته ما دام رسم مفتوحًا، فاحفظها.'],
  );
})();
