package quiz;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

public final class QuestionCatalog {
    public record Category(String id, String name) {}
    public record MusicHint(int startSeconds, int endSeconds) {}
    public record MusicClip(String videoId, int startSeconds, int endSeconds, List<MusicHint> hints, MusicHint loopHint) {
        public MusicClip { hints = List.copyOf(hints); }
    }
    public enum AnswerMatch { EXACT, ALL_CONTAIN }
    public record Question(String id, String categoryId, int number, int difficulty,
                           String prompt, List<String> acceptedAnswers, int points, AnswerMatch answerMatch, MusicClip musicClip, List<String> imageFiles, String additionalImageFile) {
        public Question {
            acceptedAnswers = List.copyOf(acceptedAnswers);
            imageFiles = List.copyOf(imageFiles);
        }
        public String imageFile() { return imageFiles.size() == 1 ? imageFiles.getFirst() : null; }
        public boolean matchesAnswer(String submitted) {
            if (submitted == null) return false;
            if (answerMatch == AnswerMatch.ALL_CONTAIN) {
                String normalized = submitted.replaceAll("(?U)\\s+", "");
                return acceptedAnswers.stream().allMatch(answer -> normalized.contains(answer.replaceAll("(?U)\\s+", "")));
            }
            return acceptedAnswers.contains(submitted.strip());
        }
    }
    private final List<Category> categories;
    private final Map<String, Question> byId;
    private final Map<String, Question> byPair;
    private final List<Question> bonusQuestions;
    private final Question practiceQuestion;
    private QuestionCatalog(List<Category> categories, Map<String, Question> ids, Map<String, Question> pairs, List<Question> bonusQuestions, Question practiceQuestion) {
        this.categories = List.copyOf(categories); byId = Map.copyOf(ids); byPair = Map.copyOf(pairs);
        this.bonusQuestions = List.copyOf(bonusQuestions);
        this.practiceQuestion = practiceQuestion;
    }
    public List<Category> categories() { return categories; }
    public Collection<Question> questions() { return byId.values(); }
    public List<Question> bonusQuestions() { return bonusQuestions; }
    public Optional<Question> findBonus(String id) { return bonusQuestions.stream().filter(q -> q.id().equals(id)).findFirst(); }
    public Optional<Question> practiceQuestion() { return Optional.ofNullable(practiceQuestion); }
    public Optional<Question> findAny(String id) {
        return find(id).or(() -> findBonus(id)).or(() -> practiceQuestion().filter(q -> q.id().equals(id)));
    }
    public Optional<Question> find(String id) { return Optional.ofNullable(byId.get(id)); }
    public Optional<Question> find(String categoryId, int number) { return Optional.ofNullable(byPair.get(categoryId + ":" + number)); }
    public static QuestionCatalog load(Path path) throws IOException {
        final String content;
        try { content = Files.readString(path, StandardCharsets.UTF_8); }
        catch (IOException e) { throw new IOException("문제 파일 읽기 실패: " + path, e); }
        return fromJson(content);
    }
    /** Production content is free-form; only structural and scoring rules are enforced. */
    public static QuestionCatalog fromJson(String content) {
        return fromJson(content, false);
    }
    public static QuestionCatalog fromJson(String content, boolean temporaryContent) {
        Object parsed = Json.parse(content);
        Map<?,?> root = object(parsed, "루트");
        List<?> rawCategories = list(root.get("categories"), "categories");
        List<?> rawQuestions = list(root.get("questions"), "questions");
        check(rawCategories.size() == 5, "categories: 카테고리는 5개여야 합니다");
        check(rawQuestions.size() == 25, "questions: 문제는 25개여야 합니다");
        List<Category> categories = new ArrayList<>();
        Set<String> categoryIds = new HashSet<>();
        for (Object item : rawCategories) {
            var row = object(item, "category");
            String id = text(row.get("id"), "category.id");
            check(categoryIds.add(id), id + ": 카테고리 ID 중복");
            categories.add(new Category(id, text(row.get("name"), id + ".name")));
        }
        Map<String,Question> ids = new LinkedHashMap<>(), pairs = new HashMap<>();
        for (Object item : rawQuestions) {
            var row = object(item, "question");
            String id = text(row.get("id"), "question.id");
            String category = text(row.get("categoryId"), id + ".categoryId");
            int number = integer(row.get("number"), id + ".number");
            int points = integer(row.get("points"), id + ".points");
            int difficulty = integer(row.get("difficulty"), id + ".difficulty");
            String prompt = !temporaryContent && row.containsKey("imageFile") && row.get("prompt") instanceof String imagePrompt
                    ? imagePrompt : text(row.get("prompt"), id + ".prompt");
            List<String> answers = list(row.get("acceptedAnswers"), id + ".acceptedAnswers").stream().map(a -> text(a, id + ".acceptedAnswers")).toList();
            check(categoryIds.contains(category), id + ": 없는 카테고리 " + category);
            check(number >= 1 && number <= 5, id + ": 번호 범위는 1~5");
            check(points == number * 100, id + ": 점수는 번호 × 100이어야 합니다");
            check(difficulty == number, id + ": 난이도와 번호 불일치");
            check(!answers.isEmpty(), id + ": 정답이 없습니다");
            if (temporaryContent) check(prompt.equals(number + "번") && answers.contains(String.valueOf(number)), id + ": 임시 문제·정답 규칙 불일치");
            MusicClip clip = parseMusicClip(row, id);
            String imageFile = null;
            if (row.containsKey("imageFile")) {
                imageFile = text(row.get("imageFile"), id + ".imageFile");
                check(imageFile.matches("[\\p{L}0-9_-]+\\.(jpg|jpeg|png|webp)"), id + ": invalid image filename");
            }
            String additionalImageFile = null;
            if (row.containsKey("additionalImageFile")) {
                additionalImageFile = text(row.get("additionalImageFile"), id + ".additionalImageFile");
                check(imageFile != null && !imageFile.equals(additionalImageFile), id + ": additional image requires a distinct first image");
                check(additionalImageFile.matches("[\\p{L}0-9_-]+\\.(jpg|jpeg|png|webp)"), id + ": invalid image filename");
            }
            var q = new Question(id, category, number, difficulty, prompt, answers, points, AnswerMatch.EXACT, clip,
                    imageFile == null ? List.of() : List.of(imageFile), additionalImageFile);
            check(ids.putIfAbsent(id, q) == null, id + ": 문제 ID 중복");
            check(pairs.putIfAbsent(category + ":" + number, q) == null, id + ": 카테고리·번호 조합 중복");
        }
        for (String category : categoryIds) for (int n = 1; n <= 5; n++) check(pairs.containsKey(category + ":" + n), category + ":" + n + ": 문제 누락");
        List<Question> bonus = new ArrayList<>();
        if (root.containsKey("bonusQuestions")) {
            List<?> rows = list(root.get("bonusQuestions"), "bonusQuestions");
            check(rows.size() == 1 || rows.size() == 5, "보너스 문제는 1개 또는 5개여야 합니다");
            check(!categoryIds.contains("BONUS"), "BONUS는 예약된 카테고리 ID입니다");
            for (Object item : rows) {
                var row = object(item, "bonusQuestion");
                String id = text(row.get("id"), "bonus.id");
                int number = bonus.size() + 1;
                check(!ids.containsKey(id) && bonus.stream().noneMatch(q -> q.id().equals(id)), "보너스 ID 중복: " + id);
                String prompt = text(row.get("prompt"), id + ".prompt");
                List<String> answers = list(row.get("acceptedAnswers"), id + ".acceptedAnswers").stream().map(a -> text(a, id + ".acceptedAnswers")).toList();
                check(!answers.isEmpty(), id + ": 정답이 없습니다");
                AnswerMatch match = AnswerMatch.EXACT;
                if (row.containsKey("answerMatch")) {
                    String mode = text(row.get("answerMatch"), id + ".answerMatch");
                    try { match = AnswerMatch.valueOf(mode); }
                    catch (IllegalArgumentException e) { throw new IllegalArgumentException(id + ": 지원하지 않는 answerMatch: " + mode); }
                }
                List<String> imageFiles = new ArrayList<>();
                if (row.containsKey("imageFiles")) {
                    for (Object file : list(row.get("imageFiles"), id + ".imageFiles")) {
                        String filename = text(file, id + ".imageFiles");
                        check(filename.matches("[\\p{L}0-9_-]+\\.(jpg|png)"), id + ": invalid image filename");
                        imageFiles.add(filename);
                    }
                }
                bonus.add(new Question(id, "BONUS", number, number, prompt, answers, 0, match, null, imageFiles, null));
            }
        }
        Question practice = null;
        if (root.containsKey("practiceQuestion")) {
            var row = object(root.get("practiceQuestion"), "practiceQuestion");
            String id = text(row.get("id"), "practice.id");
            check(!categoryIds.contains("PRACTICE") && !ids.containsKey(id) && bonus.stream().noneMatch(q -> q.id().equals(id)), "연습 문제 ID 중복: " + id);
            List<String> answers = list(row.get("acceptedAnswers"), id + ".acceptedAnswers").stream().map(a -> text(a, id + ".acceptedAnswers")).toList();
            check(!answers.isEmpty(), id + ": 정답이 없습니다");
            var clip = parseMusicClip(row, id);
            check(clip != null, id + ": 연습 음악 필요");
            String imageFile = null;
            if (row.containsKey("imageFile")) {
                imageFile = text(row.get("imageFile"), id + ".imageFile");
                check(imageFile.matches("[\\p{L}0-9_-]+\\.(jpg|jpeg|png|webp)"), id + ": invalid image filename");
            }
            practice = new Question(id, "PRACTICE", 1, 1, text(row.get("prompt"), id + ".prompt"), answers, 0, AnswerMatch.EXACT, clip, imageFile == null ? List.of() : List.of(imageFile), null);
        }
        return new QuestionCatalog(categories, ids, pairs, bonus, practice);
    }

    private static MusicClip parseMusicClip(Map<?,?> row, String id) {
        if (!row.containsKey("musicClip")) return null;
        var media = object(row.get("musicClip"), id + ".musicClip");
        String videoId = text(media.get("videoId"), id + ".musicClip.videoId");
        int start = integer(media.get("startSeconds"), id + ".musicClip.startSeconds");
        int end = integer(media.get("endSeconds"), id + ".musicClip.endSeconds");
        check(videoId.matches("[A-Za-z0-9_-]{11}"), id + ": invalid YouTube video ID");
        check(start >= 0 && end > start && end - start <= 30, id + ": invalid music clip range");
        List<MusicHint> hints = new ArrayList<>();
        if (media.containsKey("hints")) {
            List<?> rawHints = list(media.get("hints"), id + ".musicClip.hints");
            check(rawHints.size() == 3, id + ": music hints must have three parts");
            for (int i = 0; i < rawHints.size(); i++) {
                var hint = object(rawHints.get(i), id + ".musicClip.hints");
                int from = integer(hint.get("startSeconds"), id + ".hint.startSeconds");
                int to = integer(hint.get("endSeconds"), id + ".hint.endSeconds");
                check(from >= 0 && (long) to - from == (i + 1) * 2, id + ": invalid music hint duration");
                hints.add(new MusicHint(from, to));
            }
        } else {
            hints.add(new MusicHint(start, end));
        }
        int loopStart = Math.max(0, hints.getLast().startSeconds() - 10);
        check(loopStart <= Integer.MAX_VALUE - 20, id + ": invalid music loop range");
        MusicHint loopHint = new MusicHint(loopStart, loopStart + 20);
        if (media.containsKey("loopHint")) {
            var loop = object(media.get("loopHint"), id + ".musicClip.loopHint");
            int from = integer(loop.get("startSeconds"), id + ".loopHint.startSeconds");
            int to = integer(loop.get("endSeconds"), id + ".loopHint.endSeconds");
            check(from >= 0 && to > from, id + ": invalid music loop range");
            loopHint = new MusicHint(from, to);
        }
        return new MusicClip(videoId, start, end, hints, loopHint);
    }
    private static void check(boolean condition, String message) { if (!condition) throw new IllegalArgumentException("데이터 검증 오류: " + message); }
    private static Map<?,?> object(Object value, String field) { check(value instanceof Map, field + ": 객체 필요"); return (Map<?,?>)value; }
    private static List<?> list(Object value, String field) { check(value instanceof List, field + ": 배열 필요"); return (List<?>)value; }
    private static String text(Object value, String field) { check(value instanceof String && !((String)value).isBlank(), field + ": 비어 있지 않은 문자열 필요"); return (String)value; }
    private static int integer(Object value, String field) {
        check(value instanceof java.math.BigDecimal, field + ": 정수 필요");
        try { return ((java.math.BigDecimal)value).intValueExact(); }
        catch (ArithmeticException e) { throw new IllegalArgumentException("데이터 검증 오류: " + field + ": 정수 범위 오류"); }
    }
    public static void main(String[] args) throws IOException {
        var catalog = load(Path.of(args.length == 0 ? "outputs/questions.json" : args[0]));
        System.out.println("검증 완료: " + catalog.categories().size() + "개 카테고리, " + catalog.questions().size() + "개 문제, 25개 고유 조합");
    }
}
