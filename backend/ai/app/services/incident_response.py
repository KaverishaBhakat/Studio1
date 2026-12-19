"""Incident response guidance (English, Hindi, Bengali).

Deterministic templates selected by scenario and findings. FRAUDX never
submits complaints or contacts third parties, and never promises recovery.
Hindi and Bengali texts were written by the FRAUDX developers and have not
been professionally reviewed; they are labelled as translations.
"""
from __future__ import annotations

SCENARIOS = ["message_received", "link_clicked", "credentials_shared", "otp_shared", "payment_made", "account_compromised", "personal_info_exposed"]

OFFICIAL_RESOURCES = [
    {"id": "helpline_1930", "name": "National Cyber Crime Helpline", "contact": "1930", "country": "IN",
     "text": {"en": "Call 1930 (National Cyber Crime Helpline) as soon as possible, especially after a financial loss.",
              "hi": "जितनी जल्दी हो सके 1930 (राष्ट्रीय साइबर अपराध हेल्पलाइन) पर कॉल करें, खासकर पैसे के नुकसान के बाद।",
              "bn": "যত তাড়াতাড়ি সম্ভব 1930 (জাতীয় সাইবার অপরাধ হেল্পলাইন)-এ ফোন করুন, বিশেষ করে টাকা খোয়ানোর পরে।"}},
    {"id": "ncrp_portal", "name": "National Cyber Crime Reporting Portal", "contact": "cybercrime.gov.in", "country": "IN",
     "text": {"en": "File a complaint on the National Cyber Crime Reporting Portal: cybercrime.gov.in",
              "hi": "राष्ट्रीय साइबर अपराध रिपोर्टिंग पोर्टल पर शिकायत दर्ज करें: cybercrime.gov.in",
              "bn": "জাতীয় সাইবার অপরাধ রিপোর্টিং পোর্টালে অভিযোগ দায়ের করুন: cybercrime.gov.in"}},
    {"id": "bank_official", "name": "Your bank or payment app", "contact": "Use the number printed on your card or in the official app", "country": "any",
     "text": {"en": "Contact your bank or payment app only through the number on your card or inside its official app, never a number from the suspicious message.",
              "hi": "अपने बैंक या पेमेंट ऐप से केवल कार्ड पर छपे नंबर या आधिकारिक ऐप के ज़रिए संपर्क करें, संदिग्ध संदेश में दिए नंबर से कभी नहीं।",
              "bn": "ব্যাংক বা পেমেন্ট অ্যাপের সঙ্গে শুধু কার্ডে ছাপা নম্বর বা অফিসিয়াল অ্যাপের মাধ্যমে যোগাযোগ করুন, সন্দেহজনক বার্তার নম্বরে কখনও নয়।"}},
]

# id -> (priority, scenarios, en, hi, bn). Lower priority number = do first.
_ACTIONS: dict[str, tuple[int, set[str], str, str, str]] = {
    "contact_bank_now": (0, {"payment_made", "credentials_shared", "otp_shared"},
        "Call your bank or payment provider immediately to report the transaction and ask them to block or freeze it.",
        "तुरंत अपने बैंक या पेमेंट प्रदाता को कॉल करें, लेनदेन की रिपोर्ट करें और उसे रोकने या फ्रीज़ करने को कहें।",
        "অবিলম্বে আপনার ব্যাংক বা পেমেন্ট প্রদানকারীকে ফোন করে লেনদেনটি জানান এবং তা আটকাতে বা ফ্রিজ করতে বলুন।"),
    "call_1930": (1, {"payment_made"},
        "Call 1930 right away. Reporting quickly gives the best chance of stopping the money, but recovery is not guaranteed.",
        "तुरंत 1930 पर कॉल करें। जल्दी रिपोर्ट करने से पैसा रोकने की संभावना सबसे अच्छी होती है, लेकिन वापसी की गारंटी नहीं है।",
        "এখনই 1930-এ ফোন করুন। দ্রুত জানালে টাকা আটকানোর সম্ভাবনা সবচেয়ে বেশি, তবে ফেরত পাওয়ার নিশ্চয়তা নেই।"),
    "change_passwords": (2, {"credentials_shared", "account_compromised", "link_clicked"},
        "Change the password of the affected account from a trusted device, and of any account that uses the same password.",
        "किसी भरोसेमंद डिवाइस से प्रभावित खाते का पासवर्ड बदलें, और उन सभी खातों का भी जिनमें वही पासवर्ड है।",
        "বিশ্বস্ত ডিভাইস থেকে আক্রান্ত অ্যাকাউন্টের পাসওয়ার্ড বদলান, এবং যেসব অ্যাকাউন্টে একই পাসওয়ার্ড আছে সেগুলোরও।"),
    "otp_shared_alert": (1, {"otp_shared"},
        "An OTP you shared may let someone complete a payment or login. Tell your bank now and check recent transactions and logins.",
        "आपके द्वारा साझा किया गया ओटीपी किसी को भुगतान या लॉगिन करने दे सकता है। अभी बैंक को बताएं और हाल के लेनदेन व लॉगिन जांचें।",
        "আপনার দেওয়া ওটিপি দিয়ে কেউ পেমেন্ট বা লগইন করতে পারে। এখনই ব্যাংককে জানান এবং সাম্প্রতিক লেনদেন ও লগইন দেখুন।"),
    "enable_2fa": (3, {"credentials_shared", "account_compromised", "otp_shared"},
        "Turn on two-step verification and sign out of all other sessions for the affected account.",
        "प्रभावित खाते के लिए टू-स्टेप वेरिफिकेशन चालू करें और बाकी सभी सत्रों से साइन आउट करें।",
        "আক্রান্ত অ্যাকাউন্টে টু-স্টেপ ভেরিফিকেশন চালু করুন এবং অন্য সব সেশন থেকে সাইন আউট করুন।"),
    "scan_device": (3, {"link_clicked", "account_compromised"},
        "If you downloaded or installed anything, uninstall unknown apps (especially remote-access apps) and run your device's security scan.",
        "अगर आपने कुछ डाउनलोड या इंस्टॉल किया है, तो अनजान ऐप (खासकर रिमोट-एक्सेस ऐप) हटाएं और डिवाइस का सुरक्षा स्कैन चलाएं।",
        "কিছু ডাউনলোড বা ইনস্টল করে থাকলে অচেনা অ্যাপ (বিশেষত রিমোট-অ্যাক্সেস অ্যাপ) মুছে দিন এবং ডিভাইসের নিরাপত্তা স্ক্যান চালান।"),
    "do_not_engage": (4, {"message_received", "link_clicked"},
        "Do not reply, do not open links in the message and do not call numbers it provides.",
        "जवाब न दें, संदेश के लिंक न खोलें और उसमें दिए नंबरों पर कॉल न करें।",
        "উত্তর দেবেন না, বার্তার লিঙ্ক খুলবেন না এবং তাতে দেওয়া নম্বরে ফোন করবেন না।"),
    "never_share_otp": (4, {"message_received"},
        "Never share OTPs, PINs, passwords or card details. Banks and employers never ask for them.",
        "ओटीपी, पिन, पासवर्ड या कार्ड विवरण कभी साझा न करें। बैंक और नियोक्ता इन्हें कभी नहीं मांगते।",
        "ওটিপি, পিন, পাসওয়ার্ড বা কার্ডের তথ্য কখনও শেয়ার করবেন না। ব্যাংক বা নিয়োগকর্তা এগুলো কখনও চায় না।"),
    "watch_identity_misuse": (5, {"personal_info_exposed"},
        "Watch for loans or SIM cards opened in your name; you can lock Aadhaar biometrics in the official mAadhaar app or UIDAI website.",
        "अपने नाम पर खुले लोन या सिम कार्ड पर नज़र रखें; आप आधिकारिक mAadhaar ऐप या UIDAI वेबसाइट पर आधार बायोमेट्रिक लॉक कर सकते हैं।",
        "আপনার নামে খোলা লোন বা সিম কার্ডের দিকে নজর রাখুন; অফিসিয়াল mAadhaar অ্যাপ বা UIDAI ওয়েবসাইটে আধার বায়োমেট্রিক লক করতে পারেন।"),
    "verify_independently": (5, {"message_received"},
        "Verify the claim independently: contact the organisation through its official website or app, not through the message.",
        "दावे की स्वतंत्र रूप से जांच करें: संस्था से उसकी आधिकारिक वेबसाइट या ऐप के माध्यम से संपर्क करें, संदेश के ज़रिए नहीं।",
        "দাবিটি নিজে যাচাই করুন: প্রতিষ্ঠানের অফিসিয়াল ওয়েবসাইট বা অ্যাপের মাধ্যমে যোগাযোগ করুন, বার্তার মাধ্যমে নয়।"),
    "no_fees_for_jobs": (5, set(),
        "Legitimate employers do not charge registration, training or joining fees.",
        "असली नियोक्ता रजिस्ट्रेशन, ट्रेनिंग या जॉइनिंग फीस नहीं लेते।",
        "প্রকৃত নিয়োগকর্তা রেজিস্ট্রেশন, ট্রেনিং বা যোগদানের ফি নেয় না।"),
    "report_and_block": (6, {"message_received"},
        "Report the sender as spam in your messaging app and block it.",
        "अपने मैसेजिंग ऐप में भेजने वाले को स्पैम के रूप में रिपोर्ट करें और ब्लॉक करें।",
        "মেসেজিং অ্যাপে প্রেরককে স্প্যাম হিসেবে রিপোর্ট করে ব্লক করুন।"),
}

_EVIDENCE = {
    "en": ["Take screenshots of the messages, sender number or address, and the website (do not revisit the link).",
           "Keep transaction IDs, UTR numbers, dates and amounts.",
           "Do not delete the conversation; investigators may need it."],
    "hi": ["संदेशों, भेजने वाले के नंबर या पते और वेबसाइट के स्क्रीनशॉट लें (लिंक दोबारा न खोलें)।",
           "लेनदेन आईडी, UTR नंबर, तारीख और राशि संभाल कर रखें।",
           "बातचीत डिलीट न करें; जांचकर्ताओं को इसकी ज़रूरत हो सकती है।"],
    "bn": ["বার্তা, প্রেরকের নম্বর বা ঠিকানা এবং ওয়েবসাইটের স্ক্রিনশট নিন (লিঙ্কটি আবার খুলবেন না)।",
           "লেনদেন আইডি, UTR নম্বর, তারিখ ও পরিমাণ সংরক্ষণ করুন।",
           "কথোপকথন মুছবেন না; তদন্তকারীদের এটি দরকার হতে পারে।"],
}

_LIMITS = {
    "en": "FRAUDX does not file complaints or contact anyone on your behalf, and cannot guarantee that money will be recovered.",
    "hi": "FRAUDX आपकी ओर से शिकायत दर्ज नहीं करता या किसी से संपर्क नहीं करता, और पैसे वापस मिलने की गारंटी नहीं दे सकता।",
    "bn": "FRAUDX আপনার হয়ে অভিযোগ দায়ের করে না বা কারও সঙ্গে যোগাযোগ করে না, এবং টাকা ফেরতের নিশ্চয়তা দিতে পারে না।",
}


def infer_scenarios(findings: list[dict], privacy_types: list[str]) -> list[str]:
    s = {"message_received"}
    if any(t in privacy_types for t in ("AADHAAR", "PAN")):
        s.add("personal_info_exposed")
    return sorted(s)


def build_plan(scenarios: list[str], language: str, findings: list[dict] | None = None, timeline: list[dict] | None = None) -> dict:
    lang = language if language in ("en", "hi", "bn") else "en"
    idx = {"en": 2, "hi": 3, "bn": 4}[lang]
    scen = [s for s in scenarios if s in SCENARIOS] or ["message_received"]
    findings = findings or []
    job_related = any(f.get("indicatorType") in ("recruitment_fee", "advance_fee") for f in findings)
    chosen = []
    for aid, spec in _ACTIONS.items():
        if spec[1] & set(scen) or (aid == "no_fees_for_jobs" and job_related):
            chosen.append({"id": aid, "priority": spec[0], "text": spec[idx], "textEn": spec[2]})
    chosen.sort(key=lambda a: a["priority"])
    financial_loss = "payment_made" in scen
    resources = [{"id": r["id"], "name": r["name"], "contact": r["contact"], "text": r["text"][lang]} for r in OFFICIAL_RESOURCES]
    if financial_loss:
        # Bank first, then 1930, when money has moved.
        resources.sort(key=lambda r: {"bank_official": 0, "helpline_1930": 1}.get(r["id"], 2))
    return {
        "language": lang,
        "translated": lang != "en",
        "translationNote": None if lang == "en" else "Translated by the FRAUDX team from English; not professionally reviewed. English text included for reference.",
        "scenarios": scen,
        "immediateActions": [a for a in chosen if a["priority"] <= 2],
        "recoveryChecklist": [a for a in chosen if a["priority"] > 2],
        "evidencePreservation": _EVIDENCE[lang],
        "officialResources": resources,
        "timeline": sorted(timeline or [], key=lambda e: e.get("at", 0)),
        "limitations": [_LIMITS[lang]],
    }
