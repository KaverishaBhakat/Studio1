"""Multilingual indicator lexicons (English, Hindi incl. romanized, Bengali).

Each rule produces an *observed* finding with the exact matched excerpt.
Weights are engineering defaults, not validated probabilities.
"""
from __future__ import annotations

import re
from dataclasses import dataclass


@dataclass(frozen=True)
class Rule:
    indicator: str
    group: str            # evidence group
    independence: str     # findings sharing this are deduplicated together
    severity: float
    pattern: re.Pattern[str]
    explanation: str


def _r(indicator: str, group: str, independence: str, severity: float, words: list[str], explanation: str) -> Rule:
    alt = "|".join(words)
    # \b does not work for Indic scripts, so use lookarounds on letters for Latin only.
    return Rule(indicator, group, independence, severity, re.compile(rf"(?i)(?<![a-z])(?:{alt})(?![a-z])"), explanation)


SOCIAL_RULES: list[Rule] = [
    _r("artificial_urgency", "social_engineering", "se_urgency", 0.5, [
        r"urgent(?:ly)?", r"immediately", r"within \d+ (?:hours?|minutes?|mins?)", r"last chance", r"act now", r"today only", r"expires? (?:today|soon|in \d+)",
        r"before (?:midnight|it'?s too late)", r"limited (?:time|slots?|seats?)", r"turant", r"jaldi",
        "तुरंत", "तत्काल", "जल्दी", r"\d+ घंटे के (?:अंदर|भीतर)", "आज ही", "অবিলম্বে", "এখনই", "তাড়াতাড়ি", r"\d+ ঘণ্টার মধ্যে", "আজই"],
       "Pressures the reader to act quickly, a common manipulation tactic."),
    _r("threat_or_penalty", "social_engineering", "se_threat", 0.6, [
        r"(?:account|card|sim|number|connection) (?:will be |has been )?(?:blocked|suspended|deactivated|closed|disconnected)", r"legal action", r"arrest(?:ed)?",
        r"warrant", r"police (?:case|complaint)", r"fir (?:has been |will be )?(?:filed|registered|lodged)", r"penalty", r"court notice", r"money laundering",
        "ब्लॉक", "बंद कर दिया जाएगा", "गिरफ्तार", "कानूनी कार्रवाई", "जुर्माना", "वारंट", "ব্লক", "বন্ধ করে দেওয়া হবে", "গ্রেফতার", "আইনি ব্যবস্থা", "জরিমানা"],
       "Threatens loss, penalties or legal consequences to force compliance."),
    _r("digital_arrest_claim", "social_engineering", "se_authority", 0.85, [
        r"digital arrest", r"video call (?:with|from) (?:the )?(?:police|cbi|ed|customs|officer)", r"stay on (?:the )?(?:video )?call", r"do not disconnect",
        "डिजिटल अरेस्ट", "ডিজিটাল অ্যারেস্ট"],
       "Claims of 'digital arrest' are not a legal procedure; this is a known extortion script."),
    _r("authority_impersonation", "social_engineering", "se_authority", 0.45, [
        r"(?:cbi|ed|rbi|trai|customs|income tax|cyber ?crime|narcotics) (?:officer|department|official|cell)", r"reserve bank of india", r"government of india",
        "आरबीआई", "पुलिस अधिकारी", "सीबीआई", "আরবিআই", "পুলিশ অফিসার", "সিবিআই"],
       "Invokes government or regulatory authority; verify through official channels."),
    _r("secrecy_request", "social_engineering", "se_secrecy", 0.6, [
        r"do not (?:tell|inform|share this with) (?:anyone|your family|the bank)", r"keep (?:this|it) (?:confidential|secret)", r"don'?t tell anyone",
        "किसी को न बताएं", "किसी को मत बताना", "गोपनीय रखें", "কাউকে বলবেন না", "গোপন রাখুন"],
       "Asks the reader to keep the request secret, isolating them from help."),
    _r("credential_request", "social_engineering", "se_credentials", 0.8, [
        r"(?:share|send|tell|provide|enter|confirm) (?:me |us )?(?:your |the )?(?:otp|password|pin|cvv|upi pin|mpin|card details|login details|net ?banking)",
        r"\[(?:OTP|PASSWORD|CARD_CVV)_REDACTED\]", r"otp (?:bhejo|batao|share karo)",
        "ओटीपी (?:बताएं|भेजें|शेयर करें)", "पिन (?:बताएं|भेजें)", "ওটিপি (?:দিন|পাঠান|বলুন)", "পিন (?:দিন|পাঠান)"],
       "Requests secret credentials. Legitimate organisations never ask for OTPs, PINs or passwords."),
    _r("fake_reward", "social_engineering", "se_reward", 0.55, [
        r"(?:you have |you've )?won", r"lottery", r"lucky draw", r"jackpot", r"prize money", r"cash ?back of", r"free gift", r"congratulations!? you",
        r"selected for (?:a )?(?:reward|prize|bonus)", "लॉटरी", "इनाम", "जीत लिया", "बधाई हो", "লটারি", "পুরস্কার", "জিতেছেন", "অভিনন্দন"],
       "Promises an unexpected prize or reward."),
    _r("emotional_manipulation", "social_engineering", "se_emotion", 0.4, [
        r"your (?:son|daughter|child|relative) (?:is|has been) (?:in trouble|arrested|in hospital|kidnapped)", r"emergency,? (?:please )?send money",
        r"mom,? (?:i lost|this is my new number)", r"dad,? (?:i lost|this is my new number)", "मुसीबत में", "अस्पताल में", "বিপদে", "হাসপাতালে"],
       "Uses fear or sympathy about a loved one to bypass careful thinking."),
    _r("remote_access_request", "social_engineering", "se_remote", 0.75, [
        r"anydesk", r"teamviewer", r"quick ?support", r"rustdesk", r"(?:download|install) (?:this|the) app", r"screen ?shar(?:e|ing)", r"\.apk\b"],
       "Asks to install remote-access software or an unknown app."),
    _r("unsolicited_link_action", "social_engineering", "se_link", 0.3, [
        r"click (?:on )?(?:the |this )?link", r"tap (?:the |this )?link", r"(?:update|complete|verify) (?:your )?kyc", r"verify your account",
        "लिंक पर क्लिक", "केवाईसी", "লিঙ্কে ক্লিক", "কেওয়াইসি"],
       "Pushes the reader to open a link to 'verify' or 'update' details."),
]

FINANCIAL_RULES: list[Rule] = [
    _r("advance_fee", "financial", "fin_fee", 0.75, [
        r"(?:registration|processing|joining|training|security|verification|documentation|onboarding|refundable|activation|clearance|release) (?:fee|charges?|deposit|amount)",
        r"pay (?:a )?(?:small |nominal )?(?:fee|amount|deposit) (?:to|for|of)", "पंजीकरण शुल्क", "प्रोसेसिंग फीस", "रजिस्ट्रेशन फीस", "सिक्योरिटी डिपॉजिट",
        "রেজিস্ট্রেশন ফি", "প্রসেসিং ফি", "নিবন্ধন ফি", "জামানত"],
       "Requests an upfront fee before a job, loan, prize or refund is released."),
    _r("recruitment_fee", "financial", "fin_fee", 0.8, [
        r"(?:job|offer|interview|joining|placement|visa|role|position|vacancy|selected) .{0,60}(?:fee|deposit|pay)", r"(?:fee|deposit|pay) .{0,80}(?:job|offer letter|appointment letter|interview|joining|placement)",
        "नौकरी .{0,30}(?:शुल्क|फीस)", "চাকরি .{0,30}(?:ফি|টাকা)"],
       "Asks for money in connection with a job offer; genuine employers do not charge candidates."),
    _r("upi_payment_request", "financial", "fin_upi", 0.6, [
        r"\[UPI_ID_REDACTED\]@\w+", r"(?:pay|send|transfer) .{0,30}(?:upi|gpay|google pay|phonepe|paytm)", r"scan (?:the |this )?qr (?:code )?to (?:pay|receive)",
        r"upi (?:id|collect)", "यूपीआई", "ইউপিআই"],
       "Requests a UPI payment or provides a UPI ID to pay."),
    _r("receive_money_qr_trick", "financial", "fin_qr", 0.8, [
        r"scan (?:the |this )?qr (?:code )?to (?:receive|get|claim)", r"enter (?:your )?(?:upi )?pin to (?:receive|get|claim)", "पैसे पाने के लिए पिन", "টাকা পেতে পিন"],
       "Claims you must scan a QR or enter a PIN to *receive* money; UPI PINs are only needed to pay."),
    _r("payment_demand_amount", "financial", "fin_amount", 0.35, [
        r"(?:rs\.?|inr|₹)\s?\d[\d,]*(?:\.\d+)?", r"\d[\d,]* ?(?:rupees|rs\b)", r"\d[\d,]*\s?(?:रुपये|रु)", r"\d[\d,]*\s?টাকা"],
       "Mentions a specific payment amount."),
    _r("investment_promise", "financial", "fin_invest", 0.7, [
        r"guaranteed (?:returns?|profit)", r"(?:double|triple) your money", r"\d{2,3}% (?:returns?|profit) (?:in|per|every)", r"risk[- ]free (?:investment|returns?)",
        r"crypto (?:trading|investment) (?:group|scheme)", r"stock tips? (?:group|vip)", "गारंटीड रिटर्न", "पैसा दोगुना", "নিশ্চিত লাভ", "টাকা দ্বিগুণ"],
       "Promises guaranteed or unrealistic investment returns."),
    _r("refund_or_cashback_lure", "financial", "fin_refund", 0.5, [
        r"refund (?:of|for|is) (?:pending|approved|initiated)", r"claim (?:your )?refund", r"electricity bill .{0,30}(?:disconnect|unpaid)", r"tax refund",
        "रिफंड", "बिजली .{0,20}कट", "ফেরত", "বিদ্যুৎ .{0,20}বিচ্ছিন্ন"],
       "Refund, bill or cashback pretext commonly used to extract payment details."),
    _r("loan_pretext", "financial", "fin_loan", 0.45, [
        r"(?:instant|pre[- ]?approved) loan", r"loan (?:approved|sanctioned) .{0,30}(?:fee|charges|pay)", "तुरंत लोन", "লোন অনুমোদিত"],
       "Unsolicited loan offer, often paired with upfront charges."),
    _r("bank_detail_request", "financial", "fin_bank", 0.6, [
        r"(?:share|send|provide) (?:your )?(?:bank|account|card) (?:details|number)", r"\[(?:BANK_ACCOUNT|CARD_NUMBER)_REDACTED\]",
        "बैंक (?:विवरण|डिटेल)", "ব্যাংকের (?:বিবরণ|তথ্য)"],
       "Requests or contains bank or card details."),
]

ACTION_RULES: list[Rule] = [
    _r("action_click_link", "informational", "act_link", 0.0, [r"click", r"tap", r"open (?:the )?link", "क्लिक", "ক্লিক"], "Asks to open a link."),
    _r("action_pay", "informational", "act_pay", 0.0, [r"\bpay\b", r"transfer", r"deposit", "भुगतान", "পেমেন্ট", "জমা"], "Asks to make a payment."),
    _r("action_call", "informational", "act_call", 0.0, [r"call (?:us|me|this number|now)", r"whatsapp (?:us|me)", "कॉल करें", "কল করুন"], "Asks to call or message."),
    _r("action_share_info", "informational", "act_share", 0.0, [r"share (?:your )?(?:details|documents|aadhaar|pan)", r"send (?:your )?(?:documents|photo|selfie)", "दस्तावेज़ भेजें", "নথি পাঠান"], "Asks to share personal information or documents."),
    _r("action_install", "informational", "act_install", 0.0, [r"install", r"download", "डाउनलोड", "ডাউনলোড"], "Asks to install or download something."),
]


def match_rules(text: str, rules: list[Rule], max_per_rule: int = 2) -> list[tuple[Rule, str, int]]:
    hits = []
    for rule in rules:
        for i, m in enumerate(rule.pattern.finditer(text)):
            if i >= max_per_rule:
                break
            hits.append((rule, m.group(0), m.start()))
    return hits


def excerpt_around(text: str, start: int, match: str, radius: int = 60) -> str:
    """Sentence-ish window around a match, verbatim from the (redacted) text."""
    s = max(0, start - radius)
    e = min(len(text), start + len(match) + radius)
    return text[s:e].strip()
