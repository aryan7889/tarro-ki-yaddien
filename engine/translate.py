"""One line in another language. Sarvam Translate sometimes adds words nobody said, so every translation is checked."""
import config
import llm
import prompts

MODEL = "sarvam-translate:v1"
NAMES = {"as-IN": "Assamese", "bn-IN": "Bengali", "brx-IN": "Bodo", "doi-IN": "Dogri", "en-IN": "English", "gu-IN": "Gujarati",
         "hi-IN": "Hindi", "kn-IN": "Kannada", "ks-IN": "Kashmiri", "kok-IN": "Konkani", "mai-IN": "Maithili", "ml-IN": "Malayalam",
         "mni-IN": "Manipuri (Meitei script)", "mr-IN": "Marathi", "ne-IN": "Nepali", "or-IN": "Odia", "pa-IN": "Punjabi",
         "sa-IN": "Sanskrit", "sat-IN": "Santali (Ol Chiki script)", "sd-IN": "Sindhi (Devanagari script)", "ta-IN": "Tamil",
         "te-IN": "Telugu", "ur-IN": "Urdu"}
CHECKED = {"type": "object", "additionalProperties": False, "required": ["difference", "same_meaning"],
           "properties": {"difference": {"type": "string"}, "same_meaning": {"type": "boolean"}}}
WRITTEN = {"type": "object", "additionalProperties": False, "required": ["translation"], "properties": {"translation": {"type": "string"}}}


def _sarvam(client, text, source, target):
    """One line at a time: given several at once, the model leaves lines out."""
    code = {"or-IN": "od-IN"}  # the translation API has its own name for Odia
    return client.text.translate(input=text, source_language_code=code.get(source, source), target_language_code=code.get(target, target),
                                 model=MODEL, request_options={"max_retries": 6}).translated_text.strip()


def _careful(client, text, source, target):
    return llm.ask(client, prompts.TRANSLATE_SYSTEM.format(language=NAMES[target]), text, WRITTEN, lambda _: None,
                   temperature=0)["translation"].strip()


def _faithful(client, text, translated, target):
    return bool(translated) and llm.ask(client, prompts.TRANSLATION_CHECK_SYSTEM.format(language=NAMES[target]),
                                        f"Original: {text}\nTranslation: {translated}", CHECKED, lambda _: None, temperature=0)["same_meaning"]


def line(client, text, source, target):
    """The translation, or None when neither try keeps the meaning. Then the reader sees the original words."""
    for attempt in (_sarvam, _careful):
        translated = attempt(client, text, source, target)
        if _faithful(client, text, translated, target):
            return translated
    return None
