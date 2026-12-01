package quiz;

import java.text.Normalizer;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/** Local, deterministic moderation for room-visible user input. */
public final class ChatContentFilter {
    private ChatContentFilter() {}

    // Longer, unambiguous Korean expressions can be matched inside a sentence.
    private static final List<String> KOREAN = List.of(
            "씨발", "씨팔", "시발", "시팔", "쉬발", "샹년", "씹새", "씹년", "씹놈", "십새",
            "병신", "븅신", "등신", "개새끼", "개색끼", "개쉐끼", "개세끼", "개같은", "개같아", "개같네", "개년", "쌍년", "쌍놈", "엿먹어",
            "미친놈", "미친년", "지랄", "쥐랄", "좆", "존나", "존내", "보지빨", "자지빨", "딸딸이", "강간해",
            "니애미", "니애비", "느금마", "느그애미", "니엄마뒤", "애미뒤", "애비뒤", "패드립",
            "죽어버려", "죽여버린다", "뒤져라", "뒤질래", "자살해", "자살이나해", "꺼져버려",
            "한남충", "한녀충", "맘충", "틀딱충", "장애인새끼", "고아새끼"
    );
    private static final List<String> DECOMPOSED_KOREAN = KOREAN.stream().map(ChatContentFilter::compactKorean).toList();

    // Short abbreviations and English words require word boundaries to avoid matching innocent words.
    private static final Pattern SHORT_KOREAN = words(List.of("ㅅㅂ", "ㅆㅂ", "ㅂㅅ", "ㅄ", "ㅈㄹ", "ㅈ같", "ㅈㄴ", "ㅁㅊ", "씨바", "시바", "씨부랄", "꺼져", "섹스", "야동"), "\\p{L}\\p{N}");
    private static final Pattern ENGLISH = words(List.of(
            "fuck", "fucking", "fucker", "fuckers", "fuck you", "motherfucker", "shit", "shitty", "bullshit", "bitch", "bitches",
            "asshole", "assholes", "bastard", "cunt", "dickhead", "slut", "whore", "nigger", "nigga", "faggot",
            "retard", "retarded", "kys", "kill yourself", "go die", "rape you", "fck", "fuk", "wtf", "stfu"
    ), "a-z0-9");

    public static boolean isBlocked(String text) {
        if (text == null) return false;
        String normalized = Normalizer.normalize(text, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT)
                .replaceAll("\\p{Cf}", "");
        // Preserve common non-profane Korean words with overlapping syllables.
        String korean = normalized.replaceAll("[^\\p{L}\\p{N}]", "")
                .replace("시발점", " ").replace("시발역", " ").replace("시발지", " ").replace("시발차", " ");
        boolean hasJamo = korean.codePoints().anyMatch(cp -> cp >= 0x1100 && cp <= 0x11FF);
        String decomposed = hasJamo ? compactKorean(korean) : "";
        return KOREAN.stream().anyMatch(korean::contains)
                || (hasJamo && DECOMPOSED_KOREAN.stream().anyMatch(decomposed::contains))
                || SHORT_KOREAN.matcher(normalized.replaceAll("[ᄏᄒ]+", " ")).find() || ENGLISH.matcher(normalized).find();
    }

    private static Pattern words(List<String> words, String boundary) {
        String alternatives = words.stream().map(word -> Normalizer.normalize(word, Normalizer.Form.NFKC)
                .codePoints().filter(Character::isLetterOrDigit).mapToObj(cp -> Pattern.quote(Character.toString(cp)))
                .collect(Collectors.joining("[^\\p{L}\\p{N}]*"))).collect(Collectors.joining("|"));
        return Pattern.compile("(?<![" + boundary + "])(?:" + alternatives + ")(?![" + boundary + "])");
    }

    /** Compare decomposed Hangul, ignoring spaces/punctuation and initial/final consonant form. */
    private static String compactKorean(String text) {
        var compact = new StringBuilder();
        Normalizer.normalize(text, Normalizer.Form.NFKD).codePoints().filter(Character::isLetterOrDigit)
                .forEach(cp -> {
                    if (cp >= 0x11A8 && cp <= 0x11C2) {
                        compact.append("ᄀᄁᄀᄂᄂᄂᄃᄅᄅᄅᄅᄅᄅᄅᄅᄆᄇᄇᄉᄊᄋᄌᄎᄏᄐᄑᄒ".charAt(cp - 0x11A8));
                    } else compact.appendCodePoint(cp);
                });
        return compact.toString();
    }
}
