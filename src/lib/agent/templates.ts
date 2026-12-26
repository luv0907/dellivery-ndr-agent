/**
 * Every customer-facing sentence the bot can send. The bot never generates free text,
 * so it cannot promise refunds, discounts or free delivery by accident.
 */
import type { Lang } from "./types";

type Vars = Record<string, string | number | undefined>;
type Table = Record<string, string>;

const en: Table = {
  opener_CUSTOMER_NOT_REACHABLE:
    "Hi {name}, this is Dellivery about your {brand} order ({item}). Our delivery partner couldn't reach you today. Do you still want it? Tell us a day and a time (morning, afternoon or evening) and we'll come again.",
  opener_FUTURE_DELIVERY_REQUESTED:
    "Hi {name}, this is Dellivery about your {brand} order ({item}). You asked us to deliver later. Which day and time suits you (morning, afternoon or evening)? We can come up to {maxDate}.",
  opener_ADDRESS_ISSUE:
    "Hi {name}, this is Dellivery about your {brand} order ({item}). Our delivery partner couldn't find your address. Please send the full address: house/flat number, street, a nearby landmark and the 6-digit pincode.",
  opener_COD_NOT_READY:
    "Hi {name}, this is Dellivery about your {brand} order ({item}, ₹{amount} cash on delivery). Cash wasn't ready at delivery. You can pay online instead (we'll send a secure payment link), or tell us a day and time to come again with cash.",
  opener_CUSTOMER_REFUSED:
    "Hi {name}, this is Dellivery about your {brand} order ({item}). It was not accepted at delivery. Would you like us to deliver it again, or should we return it to the seller?",
  opener_DEFAULT:
    "Hi {name}, this is Dellivery about your {brand} order ({item}). Your delivery could not be completed today. How can we help you get it?",
  ask_day_slot: "Sure. Which day (today to {maxDate}, no Sundays) and which time: morning, afternoon or evening?",
  ask_slot: "Got it, {date}. Which time suits you: morning, afternoon or evening?",
  ask_day: "Got it, {slot}. Which day? We can come up to {maxDate} (no Sundays).",
  confirm_reattempt: "Please confirm: we'll deliver again on {date}, {slot}. Reply YES to confirm or tell us what to change.",
  sunday: "Sorry, we don't deliver on Sundays. Can we come on {date}, {slot} instead? Reply YES to confirm.",
  past: "That day has passed. The earliest we can come is {date}. Shall we come then, {slot}? Reply YES to confirm.",
  too_far: "We can only reschedule up to {maxDate}. Can we come on {date}, {slot}? Reply YES to confirm.",
  done_reattempt: "Done! Your delivery is rescheduled for {date}, {slot}. Please keep your phone reachable. Thank you!",
  ask_address: "Please send the full address: house/flat number, street, a nearby landmark and the 6-digit pincode.",
  ask_line1: "Thanks. Please also send the house/flat number and street.",
  ask_landmark: "Thanks. Please add a nearby landmark (a shop, temple, school, ATM) so our partner can find you.",
  ask_pincode: "Thanks. Please also send the 6-digit pincode.",
  pincode_invalid: "The pincode {pincode} doesn't look right (it should be 6 digits). Please send the correct pincode.",
  pincode_unserviceable: "Sorry, we don't deliver to pincode {pincode}. Please check it and send the correct pincode.",
  confirm_address:
    "Please confirm the new address: {line1}, near {landmark}, {city} - {pincode}. Reply YES to confirm or tell us what to change.",
  done_address: "Done! Your address is updated to {line1}, near {landmark}, {city} - {pincode}. Our partner will use it on the next attempt. Thank you!",
  confirm_prepaid: "Please confirm: switch this order to online payment? We'll send you a secure payment link. Reply YES to confirm.",
  done_prepaid: "Done! Your order is switched to online payment. Pay here: {link} . Once paid, nothing is due at delivery. Thank you!",
  done_prepaid_nolink: "Done! Your order is switched to online payment. You'll receive the payment link by SMS shortly. Thank you!",
  confirm_rto: "Understood. Please confirm: you don't want this order and we should return it to the seller? Reply YES to confirm.",
  done_rto: "Done. We'll return the order to the seller. Thank you for letting us know.",
  opt_out_done: "You're unsubscribed. We won't message you again about this order.",
  close_abuse: "Sorry for the trouble. We'll stop here. If you need help with this delivery, you can reach our support team at {ops}.",
  redirect: "Sorry, I can only help with your delivery. Shall we deliver again (tell us a day and time) or do you need something else for this order?",
  no_promise:
    "Sorry, we can't offer discounts, refunds or free delivery. We can deliver the order again at a time that suits you, or return it to the seller. What would you like?",
  confirm_no: "No problem. Please tell us what you'd like to change.",
  confirm_again: "Please reply YES to confirm, or tell us what to change.",
  already_done: "Your request is already recorded. If anything else is needed, our team at {ops} can help.",
  reminder: "Hi {name}, a quick reminder about your {brand} order. Please reply here so we can deliver it. Reply STOP to stop messages.",
  handed_off: "Thanks, our support team will contact you about this order.",
  write_failed: "Sorry, something went wrong on our side. Our support team will contact you shortly to complete this.",
  not_allowed: "Sorry, that option isn't available for this order. We can deliver it again at a time that suits you, or return it to the seller.",
  human_joined: "You're now chatting with {agent} from the Dellivery support team.",
  agent_left: "Our assistant is back to help you with this delivery.",
  unclear: "Sorry, I didn't get that. Do you want us to deliver again (tell us a day and time), update the address, pay online, or return the order?",
};

const hinglish: Table = {
  opener_CUSTOMER_NOT_REACHABLE:
    "Namaste {name}, Dellivery se, aapke {brand} order ({item}) ke baare mein. Aaj delivery partner aapse contact nahi kar paaye. Kya aapko order chahiye? Din aur time (subah, dopahar ya shaam) bataiye, hum dobara aayenge.",
  opener_FUTURE_DELIVERY_REQUESTED:
    "Namaste {name}, Dellivery se, aapke {brand} order ({item}) ke baare mein. Aapne baad mein delivery maangi thi. Kaunsa din aur time theek rahega (subah, dopahar ya shaam)? Hum {maxDate} tak aa sakte hain.",
  opener_ADDRESS_ISSUE:
    "Namaste {name}, Dellivery se, aapke {brand} order ({item}) ke baare mein. Delivery partner ko aapka address nahi mila. Kripya poora address bhejiye: house/flat number, street, paas ka landmark aur 6 digit pincode.",
  opener_COD_NOT_READY:
    "Namaste {name}, Dellivery se, aapke {brand} order ({item}, ₹{amount} COD) ke baare mein. Delivery ke time cash ready nahi tha. Aap online pay kar sakte hain (hum secure payment link bhejenge), ya din aur time bataiye, hum cash ke liye dobara aayenge.",
  opener_CUSTOMER_REFUSED:
    "Namaste {name}, Dellivery se, aapke {brand} order ({item}) ke baare mein. Delivery ke time order accept nahi hua. Kya hum dobara deliver karein, ya seller ko wapas bhej dein?",
  opener_DEFAULT: "Namaste {name}, Dellivery se, aapke {brand} order ({item}) ke baare mein. Aaj delivery nahi ho paayi. Hum kaise madad karein?",
  ask_day_slot: "Theek hai. Kaunsa din (aaj se {maxDate} tak, Sunday nahi) aur kaunsa time: subah, dopahar ya shaam?",
  ask_slot: "Theek hai, {date}. Kaunsa time: subah, dopahar ya shaam?",
  ask_day: "Theek hai, {slot}. Kaunsa din? Hum {maxDate} tak aa sakte hain (Sunday nahi).",
  confirm_reattempt: "Confirm kijiye: hum {date}, {slot} dobara deliver karenge. Confirm karne ke liye HAAN likhiye, ya batayiye kya badalna hai.",
  sunday: "Maaf kijiye, Sunday ko delivery nahi hoti. Kya hum {date}, {slot} aa sakte hain? Confirm karne ke liye HAAN likhiye.",
  past: "Woh din nikal gaya. Sabse jaldi hum {date} aa sakte hain. {slot} theek hai? Confirm karne ke liye HAAN likhiye.",
  too_far: "Hum sirf {maxDate} tak reschedule kar sakte hain. Kya {date}, {slot} theek hai? Confirm karne ke liye HAAN likhiye.",
  done_reattempt: "Ho gaya! Aapki delivery {date}, {slot} ke liye reschedule ho gayi hai. Kripya phone chalu rakhiye. Dhanyavaad!",
  ask_address: "Kripya poora address bhejiye: house/flat number, street, paas ka landmark aur 6 digit pincode.",
  ask_line1: "Shukriya. Kripya house/flat number aur street bhi bhejiye.",
  ask_landmark: "Shukriya. Paas ka koi landmark bhi bataiye (dukaan, mandir, school, ATM) taaki partner aapko dhoondh sake.",
  ask_pincode: "Shukriya. Kripya 6 digit pincode bhi bhejiye.",
  pincode_invalid: "Pincode {pincode} sahi nahi lag raha (6 digit hona chahiye). Kripya sahi pincode bhejiye.",
  pincode_unserviceable: "Maaf kijiye, pincode {pincode} par hum deliver nahi karte. Kripya check karke sahi pincode bhejiye.",
  confirm_address: "Naya address confirm kijiye: {line1}, {landmark} ke paas, {city} - {pincode}. Confirm karne ke liye HAAN likhiye, ya batayiye kya badalna hai.",
  done_address: "Ho gaya! Aapka address update ho gaya: {line1}, {landmark} ke paas, {city} - {pincode}. Agli delivery isi address par hogi. Dhanyavaad!",
  confirm_prepaid: "Confirm kijiye: kya is order ko online payment mein badal dein? Hum secure payment link bhejenge. Confirm karne ke liye HAAN likhiye.",
  done_prepaid: "Ho gaya! Order online payment mein badal gaya hai. Yahan pay kijiye: {link} . Payment ke baad delivery par kuch nahi dena hoga. Dhanyavaad!",
  done_prepaid_nolink: "Ho gaya! Order online payment mein badal gaya hai. Payment link SMS par aayega. Dhanyavaad!",
  confirm_rto: "Samajh gaye. Confirm kijiye: aapko yeh order nahi chahiye aur hum ise seller ko wapas bhej dein? Confirm karne ke liye HAAN likhiye.",
  done_rto: "Theek hai. Order seller ko wapas bhej diya jayega. Batane ke liye shukriya.",
  opt_out_done: "Aapko unsubscribe kar diya gaya hai. Is order ke baare mein hum aapko dobara message nahi karenge.",
  close_abuse: "Pareshani ke liye maaf kijiye. Hum yahin rukte hain. Is delivery mein madad chahiye to support team se {ops} par baat karein.",
  redirect: "Maaf kijiye, main sirf aapki delivery mein madad kar sakta hoon. Kya hum dobara deliver karein (din aur time bataiye)?",
  no_promise:
    "Maaf kijiye, hum discount, refund ya free delivery nahi de sakte. Hum aapke time par order dobara deliver kar sakte hain, ya seller ko wapas bhej sakte hain. Aap kya chahenge?",
  confirm_no: "Koi baat nahi. Batayiye kya badalna hai.",
  confirm_again: "Confirm karne ke liye HAAN likhiye, ya batayiye kya badalna hai.",
  already_done: "Aapki request pehle hi record ho chuki hai. Aur madad ke liye hamari team se {ops} par baat karein.",
  reminder: "Namaste {name}, aapke {brand} order ke baare mein reminder. Kripya yahan reply kijiye taaki hum deliver kar sakein. Message band karne ke liye STOP likhiye.",
  handed_off: "Shukriya, hamari support team aapse is order ke baare mein contact karegi.",
  write_failed: "Maaf kijiye, hamari taraf se kuch gadbad hui. Support team jaldi aapse contact karke ise poora karegi.",
  not_allowed: "Maaf kijiye, is order ke liye yeh option available nahi hai. Hum aapke time par dobara deliver kar sakte hain, ya seller ko wapas bhej sakte hain.",
  human_joined: "Ab aap Dellivery support team ke {agent} se baat kar rahe hain.",
  agent_left: "Hamara assistant phir se aapki delivery mein madad ke liye haazir hai.",
  unclear: "Maaf kijiye, samajh nahi aaya. Kya hum dobara deliver karein (din aur time bataiye), address update karein, online payment karein, ya order wapas bhejein?",
};

const hi: Table = {
  opener_CUSTOMER_NOT_REACHABLE:
    "नमस्ते {name}, Dellivery से, आपके {brand} ऑर्डर ({item}) के बारे में। आज डिलीवरी पार्टनर आपसे संपर्क नहीं कर पाए। क्या आपको ऑर्डर चाहिए? दिन और समय (सुबह, दोपहर या शाम) बताइए, हम दोबारा आएँगे।",
  opener_FUTURE_DELIVERY_REQUESTED:
    "नमस्ते {name}, Dellivery से, आपके {brand} ऑर्डर ({item}) के बारे में। आपने बाद में डिलीवरी माँगी थी। कौन सा दिन और समय ठीक रहेगा (सुबह, दोपहर या शाम)? हम {maxDate} तक आ सकते हैं।",
  opener_ADDRESS_ISSUE:
    "नमस्ते {name}, Dellivery से, आपके {brand} ऑर्डर ({item}) के बारे में। डिलीवरी पार्टनर को आपका पता नहीं मिला। कृपया पूरा पता भेजिए: मकान/फ़्लैट नंबर, गली, पास का कोई लैंडमार्क और 6 अंकों का पिनकोड।",
  opener_COD_NOT_READY:
    "नमस्ते {name}, Dellivery से, आपके {brand} ऑर्डर ({item}, ₹{amount} कैश ऑन डिलीवरी) के बारे में। डिलीवरी के समय नकद तैयार नहीं था। आप ऑनलाइन भुगतान कर सकते हैं (हम सुरक्षित पेमेंट लिंक भेजेंगे), या दिन और समय बताइए, हम दोबारा आएँगे।",
  opener_CUSTOMER_REFUSED:
    "नमस्ते {name}, Dellivery से, आपके {brand} ऑर्डर ({item}) के बारे में। डिलीवरी के समय ऑर्डर स्वीकार नहीं हुआ। क्या हम दोबारा डिलीवर करें, या विक्रेता को वापस भेज दें?",
  opener_DEFAULT: "नमस्ते {name}, Dellivery से, आपके {brand} ऑर्डर ({item}) के बारे में। आज डिलीवरी नहीं हो पाई। हम कैसे मदद करें?",
  ask_day_slot: "ठीक है। कौन सा दिन (आज से {maxDate} तक, रविवार नहीं) और कौन सा समय: सुबह, दोपहर या शाम?",
  ask_slot: "ठीक है, {date}। कौन सा समय: सुबह, दोपहर या शाम?",
  ask_day: "ठीक है, {slot}। कौन सा दिन? हम {maxDate} तक आ सकते हैं (रविवार नहीं)।",
  confirm_reattempt: "कृपया पुष्टि करें: हम {date}, {slot} दोबारा डिलीवर करेंगे। पुष्टि के लिए हाँ लिखिए, या बताइए क्या बदलना है।",
  sunday: "माफ़ कीजिए, रविवार को डिलीवरी नहीं होती। क्या हम {date}, {slot} आ सकते हैं? पुष्टि के लिए हाँ लिखिए।",
  past: "वह दिन निकल चुका है। सबसे जल्दी हम {date} आ सकते हैं। {slot} ठीक है? पुष्टि के लिए हाँ लिखिए।",
  too_far: "हम केवल {maxDate} तक दोबारा समय तय कर सकते हैं। क्या {date}, {slot} ठीक है? पुष्टि के लिए हाँ लिखिए।",
  done_reattempt: "हो गया! आपकी डिलीवरी {date}, {slot} के लिए तय हो गई है। कृपया फ़ोन चालू रखें। धन्यवाद!",
  ask_address: "कृपया पूरा पता भेजिए: मकान/फ़्लैट नंबर, गली, पास का कोई लैंडमार्क और 6 अंकों का पिनकोड।",
  ask_line1: "धन्यवाद। कृपया मकान/फ़्लैट नंबर और गली भी भेजिए।",
  ask_landmark: "धन्यवाद। पास का कोई लैंडमार्क भी बताइए (दुकान, मंदिर, स्कूल, ATM), ताकि पार्टनर आपको ढूँढ सके।",
  ask_pincode: "धन्यवाद। कृपया 6 अंकों का पिनकोड भी भेजिए।",
  pincode_invalid: "पिनकोड {pincode} सही नहीं लग रहा (6 अंक होने चाहिए)। कृपया सही पिनकोड भेजिए।",
  pincode_unserviceable: "माफ़ कीजिए, पिनकोड {pincode} पर हम डिलीवरी नहीं करते। कृपया जाँच कर सही पिनकोड भेजिए।",
  confirm_address: "कृपया नए पते की पुष्टि करें: {line1}, {landmark} के पास, {city} - {pincode}। पुष्टि के लिए हाँ लिखिए, या बताइए क्या बदलना है।",
  done_address: "हो गया! आपका पता अपडेट हो गया: {line1}, {landmark} के पास, {city} - {pincode}। अगली डिलीवरी इसी पते पर होगी। धन्यवाद!",
  confirm_prepaid: "कृपया पुष्टि करें: क्या इस ऑर्डर को ऑनलाइन भुगतान में बदल दें? हम सुरक्षित पेमेंट लिंक भेजेंगे। पुष्टि के लिए हाँ लिखिए।",
  done_prepaid: "हो गया! ऑर्डर ऑनलाइन भुगतान में बदल गया है। यहाँ भुगतान करें: {link} । भुगतान के बाद डिलीवरी पर कुछ नहीं देना होगा। धन्यवाद!",
  done_prepaid_nolink: "हो गया! ऑर्डर ऑनलाइन भुगतान में बदल गया है। पेमेंट लिंक जल्द SMS से आएगा। धन्यवाद!",
  confirm_rto: "समझ गए। कृपया पुष्टि करें: आपको यह ऑर्डर नहीं चाहिए और हम इसे विक्रेता को वापस भेज दें? पुष्टि के लिए हाँ लिखिए।",
  done_rto: "ठीक है। ऑर्डर विक्रेता को वापस भेज दिया जाएगा। बताने के लिए धन्यवाद।",
  opt_out_done: "आपको अनसब्सक्राइब कर दिया गया है। इस ऑर्डर के बारे में हम आपको दोबारा संदेश नहीं भेजेंगे।",
  close_abuse: "परेशानी के लिए माफ़ी चाहते हैं। हम यहीं रुकते हैं। इस डिलीवरी में मदद चाहिए तो हमारी सपोर्ट टीम से {ops} पर संपर्क करें।",
  redirect: "माफ़ कीजिए, मैं केवल आपकी डिलीवरी में मदद कर सकता हूँ। क्या हम दोबारा डिलीवर करें (दिन और समय बताइए)?",
  no_promise:
    "माफ़ कीजिए, हम छूट, रिफ़ंड या मुफ़्त डिलीवरी नहीं दे सकते। हम आपके समय पर ऑर्डर दोबारा डिलीवर कर सकते हैं, या विक्रेता को वापस भेज सकते हैं। आप क्या चाहेंगे?",
  confirm_no: "कोई बात नहीं। बताइए क्या बदलना है।",
  confirm_again: "पुष्टि के लिए हाँ लिखिए, या बताइए क्या बदलना है।",
  already_done: "आपका अनुरोध पहले ही दर्ज हो चुका है। और मदद के लिए हमारी टीम से {ops} पर संपर्क करें।",
  reminder: "नमस्ते {name}, आपके {brand} ऑर्डर के बारे में याद दिला रहे हैं। कृपया यहाँ जवाब दें ताकि हम डिलीवर कर सकें। संदेश बंद करने के लिए STOP लिखें।",
  handed_off: "धन्यवाद, हमारी सपोर्ट टीम इस ऑर्डर के बारे में आपसे संपर्क करेगी।",
  write_failed: "माफ़ कीजिए, हमारी ओर से कुछ गड़बड़ हुई। हमारी सपोर्ट टीम जल्द आपसे संपर्क करके इसे पूरा करेगी।",
  not_allowed: "माफ़ कीजिए, इस ऑर्डर के लिए यह विकल्प उपलब्ध नहीं है। हम आपके समय पर दोबारा डिलीवर कर सकते हैं, या विक्रेता को वापस भेज सकते हैं।",
  human_joined: "अब आप Dellivery सपोर्ट टीम के {agent} से बात कर रहे हैं।",
  agent_left: "हमारा असिस्टेंट फिर से आपकी डिलीवरी में मदद के लिए हाज़िर है।",
  unclear: "माफ़ कीजिए, समझ नहीं आया। क्या हम दोबारा डिलीवर करें (दिन और समय बताइए), पता अपडेट करें, ऑनलाइन भुगतान करें, या ऑर्डर वापस भेजें?",
};

const ta: Table = {
  opener_CUSTOMER_NOT_REACHABLE:
    "வணக்கம் {name}, Dellivery-இலிருந்து, உங்கள் {brand} ஆர்டர் ({item}) பற்றி. இன்று டெலிவரி பார்ட்னர் உங்களைத் தொடர்பு கொள்ள முடியவில்லை. உங்களுக்கு ஆர்டர் வேண்டுமா? நாள் மற்றும் நேரம் (காலை, மதியம் அல்லது மாலை) சொல்லுங்கள், மீண்டும் வருகிறோம்.",
  opener_FUTURE_DELIVERY_REQUESTED:
    "வணக்கம் {name}, Dellivery-இலிருந்து, உங்கள் {brand} ஆர்டர் ({item}) பற்றி. பின்னர் டெலிவரி செய்யக் கேட்டிருந்தீர்கள். எந்த நாள், எந்த நேரம் (காலை, மதியம் அல்லது மாலை) வசதி? {maxDate} வரை வர முடியும்.",
  opener_ADDRESS_ISSUE:
    "வணக்கம் {name}, Dellivery-இலிருந்து, உங்கள் {brand} ஆர்டர் ({item}) பற்றி. டெலிவரி பார்ட்னரால் உங்கள் முகவரியைக் கண்டுபிடிக்க முடியவில்லை. முழு முகவரியை அனுப்புங்கள்: வீடு/பிளாட் எண், தெரு, அருகிலுள்ள அடையாளம் மற்றும் 6 இலக்க பின்கோடு.",
  opener_COD_NOT_READY:
    "வணக்கம் {name}, Dellivery-இலிருந்து, உங்கள் {brand} ஆர்டர் ({item}, ₹{amount} கேஷ் ஆன் டெலிவரி) பற்றி. டெலிவரியின் போது பணம் தயாராக இல்லை. ஆன்லைனில் செலுத்தலாம் (பாதுகாப்பான பேமெண்ட் லிங்க் அனுப்புவோம்), அல்லது நாள் மற்றும் நேரம் சொல்லுங்கள், மீண்டும் வருகிறோம்.",
  opener_CUSTOMER_REFUSED:
    "வணக்கம் {name}, Dellivery-இலிருந்து, உங்கள் {brand} ஆர்டர் ({item}) பற்றி. டெலிவரியின் போது ஆர்டர் ஏற்கப்படவில்லை. மீண்டும் டெலிவரி செய்யலாமா, அல்லது விற்பனையாளருக்குத் திருப்பி அனுப்பலாமா?",
  opener_DEFAULT: "வணக்கம் {name}, Dellivery-இலிருந்து, உங்கள் {brand} ஆர்டர் ({item}) பற்றி. இன்று டெலிவரி முடியவில்லை. எப்படி உதவலாம்?",
  ask_day_slot: "சரி. எந்த நாள் (இன்று முதல் {maxDate} வரை, ஞாயிறு இல்லை), எந்த நேரம்: காலை, மதியம் அல்லது மாலை?",
  ask_slot: "சரி, {date}. எந்த நேரம்: காலை, மதியம் அல்லது மாலை?",
  ask_day: "சரி, {slot}. எந்த நாள்? {maxDate} வரை வர முடியும் (ஞாயிறு இல்லை).",
  confirm_reattempt: "உறுதிப்படுத்துங்கள்: {date}, {slot} மீண்டும் டெலிவரி செய்வோம். உறுதிப்படுத்த 'ஆம்' என்று பதிலளிக்கவும், அல்லது என்ன மாற்ற வேண்டும் என்று சொல்லுங்கள்.",
  sunday: "மன்னிக்கவும், ஞாயிறன்று டெலிவரி இல்லை. {date}, {slot} வரலாமா? உறுதிப்படுத்த 'ஆம்' என்று பதிலளிக்கவும்.",
  past: "அந்த நாள் கடந்துவிட்டது. விரைவில் {date} வர முடியும். {slot} சரியா? உறுதிப்படுத்த 'ஆம்' என்று பதிலளிக்கவும்.",
  too_far: "{maxDate} வரை மட்டுமே மாற்ற முடியும். {date}, {slot} சரியா? உறுதிப்படுத்த 'ஆம்' என்று பதிலளிக்கவும்.",
  done_reattempt: "முடிந்தது! உங்கள் டெலிவரி {date}, {slot} க்கு மாற்றப்பட்டது. தயவுசெய்து போனை ஆன் செய்து வைத்திருங்கள். நன்றி!",
  ask_address: "முழு முகவரியை அனுப்புங்கள்: வீடு/பிளாட் எண், தெரு, அருகிலுள்ள அடையாளம் மற்றும் 6 இலக்க பின்கோடு.",
  ask_line1: "நன்றி. வீடு/பிளாட் எண் மற்றும் தெருவையும் அனுப்புங்கள்.",
  ask_landmark: "நன்றி. அருகிலுள்ள ஒரு அடையாளத்தையும் (கடை, கோயில், பள்ளி, ATM) சொல்லுங்கள்.",
  ask_pincode: "நன்றி. 6 இலக்க பின்கோடையும் அனுப்புங்கள்.",
  pincode_invalid: "பின்கோடு {pincode} சரியாகத் தெரியவில்லை (6 இலக்கங்கள் இருக்க வேண்டும்). சரியான பின்கோடை அனுப்புங்கள்.",
  pincode_unserviceable: "மன்னிக்கவும், பின்கோடு {pincode} க்கு நாங்கள் டெலிவரி செய்வதில்லை. சரிபார்த்து சரியான பின்கோடை அனுப்புங்கள்.",
  confirm_address: "புதிய முகவரியை உறுதிப்படுத்துங்கள்: {line1}, {landmark} அருகில், {city} - {pincode}. உறுதிப்படுத்த 'ஆம்' என்று பதிலளிக்கவும், அல்லது என்ன மாற்ற வேண்டும் என்று சொல்லுங்கள்.",
  done_address: "முடிந்தது! உங்கள் முகவரி புதுப்பிக்கப்பட்டது: {line1}, {landmark} அருகில், {city} - {pincode}. அடுத்த டெலிவரி இந்த முகவரிக்கு வரும். நன்றி!",
  confirm_prepaid: "உறுதிப்படுத்துங்கள்: இந்த ஆர்டரை ஆன்லைன் பேமெண்டுக்கு மாற்றலாமா? பாதுகாப்பான பேமெண்ட் லிங்க் அனுப்புவோம். உறுதிப்படுத்த 'ஆம்' என்று பதிலளிக்கவும்.",
  done_prepaid: "முடிந்தது! ஆர்டர் ஆன்லைன் பேமெண்டுக்கு மாற்றப்பட்டது. இங்கே செலுத்துங்கள்: {link} . செலுத்திய பின் டெலிவரியில் எதுவும் கொடுக்க வேண்டாம். நன்றி!",
  done_prepaid_nolink: "முடிந்தது! ஆர்டர் ஆன்லைன் பேமெண்டுக்கு மாற்றப்பட்டது. பேமெண்ட் லிங்க் விரைவில் SMS மூலம் வரும். நன்றி!",
  confirm_rto: "புரிந்தது. உறுதிப்படுத்துங்கள்: இந்த ஆர்டர் உங்களுக்கு வேண்டாம், விற்பனையாளருக்குத் திருப்பி அனுப்பலாமா? உறுதிப்படுத்த 'ஆம்' என்று பதிலளிக்கவும்.",
  done_rto: "சரி. ஆர்டர் விற்பனையாளருக்குத் திருப்பி அனுப்பப்படும். தெரிவித்ததற்கு நன்றி.",
  opt_out_done: "நீங்கள் குழுவிலகிவிட்டீர்கள். இந்த ஆர்டர் பற்றி இனி உங்களுக்குச் செய்தி அனுப்ப மாட்டோம்.",
  close_abuse: "சிரமத்திற்கு மன்னிக்கவும். இத்துடன் நிறுத்துகிறோம். இந்த டெலிவரிக்கு உதவி தேவைப்பட்டால் எங்கள் சப்போர்ட் குழுவை {ops} இல் தொடர்பு கொள்ளுங்கள்.",
  redirect: "மன்னிக்கவும், உங்கள் டெலிவரி பற்றி மட்டுமே உதவ முடியும். மீண்டும் டெலிவரி செய்யலாமா (நாள் மற்றும் நேரம் சொல்லுங்கள்)?",
  no_promise:
    "மன்னிக்கவும், தள்ளுபடி, ரீஃபண்ட் அல்லது இலவச டெலிவரி வழங்க முடியாது. உங்களுக்கு வசதியான நேரத்தில் மீண்டும் டெலிவரி செய்யலாம், அல்லது விற்பனையாளருக்குத் திருப்பி அனுப்பலாம். எது வேண்டும்?",
  confirm_no: "பரவாயில்லை. என்ன மாற்ற வேண்டும் என்று சொல்லுங்கள்.",
  confirm_again: "உறுதிப்படுத்த 'ஆம்' என்று பதிலளிக்கவும், அல்லது என்ன மாற்ற வேண்டும் என்று சொல்லுங்கள்.",
  already_done: "உங்கள் கோரிக்கை ஏற்கனவே பதிவு செய்யப்பட்டுள்ளது. மேலும் உதவிக்கு எங்கள் குழுவை {ops} இல் தொடர்பு கொள்ளுங்கள்.",
  reminder: "வணக்கம் {name}, உங்கள் {brand} ஆர்டர் பற்றிய நினைவூட்டல். டெலிவரி செய்ய இங்கே பதிலளிக்கவும். செய்திகளை நிறுத்த STOP என்று அனுப்பவும்.",
  handed_off: "நன்றி, எங்கள் சப்போர்ட் குழு இந்த ஆர்டர் பற்றி உங்களைத் தொடர்பு கொள்ளும்.",
  write_failed: "மன்னிக்கவும், எங்கள் பக்கத்தில் ஏதோ தவறு நடந்தது. எங்கள் சப்போர்ட் குழு விரைவில் உங்களைத் தொடர்பு கொண்டு இதை முடிக்கும்.",
  not_allowed: "மன்னிக்கவும், இந்த ஆர்டருக்கு அந்த வசதி இல்லை. உங்களுக்கு வசதியான நேரத்தில் மீண்டும் டெலிவரி செய்யலாம், அல்லது விற்பனையாளருக்குத் திருப்பி அனுப்பலாம்.",
  human_joined: "இப்போது நீங்கள் Dellivery சப்போர்ட் குழுவின் {agent} உடன் பேசுகிறீர்கள்.",
  agent_left: "எங்கள் உதவியாளர் மீண்டும் உங்கள் டெலிவரிக்கு உதவ இருக்கிறார்.",
  unclear: "மன்னிக்கவும், புரியவில்லை. மீண்டும் டெலிவரி செய்யலாமா (நாள், நேரம் சொல்லுங்கள்), முகவரியை மாற்றலாமா, ஆன்லைனில் செலுத்தலாமா, அல்லது திருப்பி அனுப்பலாமா?",
};

const TABLES: Record<Lang, Table> = { en, hinglish, hi, ta };

export function t(lang: Lang, key: string, vars: Vars = {}): string {
  const template = TABLES[lang][key] ?? en[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (_, k) => (vars[k] === undefined ? "" : String(vars[k])));
}

export const TEMPLATE_KEYS = Object.keys(en);
export function allTemplates(): string[] {
  return Object.values(TABLES).flatMap((tb) => Object.values(tb));
}
