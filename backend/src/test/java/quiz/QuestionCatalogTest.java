package quiz;

import java.nio.file.*;

public class QuestionCatalogTest {
    private static int passed;
    private static void verify(boolean ok) { if (!ok) throw new AssertionError(); passed++; }
    private static void rejects(Runnable action, String message) {
        try { action.run(); throw new AssertionError("예외 없음: " + message); }
        catch (IllegalArgumentException e) { verify(e.getMessage().contains(message)); }
    }
    public static void main(String[] args) throws Exception {
        String source = Files.readString(Path.of("backend/src/test/resources/questions-fixture.json"));
        var catalog = QuestionCatalog.load(Path.of("backend/src/test/resources/questions-fixture.json"));
        verify(catalog.questions().size() == 25);
        verify(catalog.find("C1Q1").orElseThrow().points() == 100);
        verify(catalog.find("C1Q1").orElseThrow().musicClip().startSeconds() == 5);
        verify(catalog.find("C1Q1").orElseThrow().imageFile().equals("C2Q1.jpg"));
        rejects(() -> QuestionCatalog.fromJson(source.replace("C2Q1.jpg", "../C2Q1.jpg")), "invalid image filename");
        rejects(() -> QuestionCatalog.fromJson(source.replace("\"endSeconds\": 13", "\"endSeconds\": 4")), "invalid music clip range");
        rejects(() -> QuestionCatalog.fromJson(source.replace("ee2mcqcGL_c", "invalid")), "invalid YouTube video ID");
        verify(catalog.find("C5", 5).orElseThrow().acceptedAnswers().equals(java.util.List.of("5")));
        for (var q : catalog.questions()) verify(catalog.find(q.categoryId(), q.number()).orElseThrow().equals(q));
        rejects(() -> QuestionCatalog.fromJson(source.replaceFirst("\"points\": 100", "\"points\": 999"), true), "C1Q1");
        rejects(() -> QuestionCatalog.fromJson(source.replace("\"id\": \"C1Q2\"", "\"id\": \"C1Q1\""), true), "ID 중복");
        rejects(() -> QuestionCatalog.fromJson(source.replace("\"categoryId\": \"C2\"", "\"categoryId\": \"C1\""), true), "조합 중복");
        rejects(() -> QuestionCatalog.fromJson(source.replaceFirst("(?ms)^    \\{\\s*\"id\": \"C1Q1\".*?^    \\},", ""), true), "25개");
        rejects(() -> QuestionCatalog.fromJson(source.replaceFirst("\"categoryId\": \"C1\"", "\"categoryId\": \"NO\""), true), "없는 카테고리");
        rejects(() -> QuestionCatalog.fromJson(source.replaceFirst("\"difficulty\": 1", "\"difficulty\": 2"), true), "난이도");
        rejects(() -> QuestionCatalog.fromJson(source.replaceFirst("\"prompt\": \"1번\"", "\"prompt\": \"\""), true), "prompt");
        verify(QuestionCatalog.fromJson(source.replaceFirst("\"prompt\": \"1번\"", "\"prompt\": \"\"")).find("C1Q1").orElseThrow().prompt().isEmpty());
        rejects(() -> QuestionCatalog.fromJson(source.replaceFirst("\"prompt\": \"2번\"", "\"prompt\": \"\"")), "prompt");
        rejects(() -> QuestionCatalog.fromJson(source.replaceFirst("\"1\"", "\"\""), true), "acceptedAnswers");
        rejects(() -> QuestionCatalog.fromJson("{broken", true), "JSON 해석 오류");
        rejects(() -> QuestionCatalog.fromJson(source + " garbage", true), "JSON 해석 오류");
        rejects(() -> QuestionCatalog.fromJson(source.replaceFirst("\"number\": 1", "\"number\": 1.5"), true), "정수");
        String real = source.replace("\"prompt\": \"1번\"", "\"prompt\": \"실제 문제\"")
                .replaceFirst("\"1\"", "\"세종대왕\"");
        verify(QuestionCatalog.fromJson(real).questions().size() == 25);
        verify(QuestionCatalog.fromJson(real).find("C1Q1").orElseThrow().acceptedAnswers().contains("세종대왕"));
        verify(QuestionCatalog.load(Path.of("outputs/questions.json")).questions().size() == 25);
        var updatedCatalog = QuestionCatalog.load(Path.of("outputs/questions.json"));
        var practice = updatedCatalog.practiceQuestion().orElseThrow();
        verify(practice.id().equals("PQ1") && practice.points() == 0 && practice.matchesAnswer("BAD") && practice.matchesAnswer("배드"));
        verify(practice.musicClip().videoId().equals("-q_S27LbNKU") && updatedCatalog.find("PQ1").isEmpty());
        verify(practice.musicClip().loopHint().equals(new QuestionCatalog.MusicHint(160, 186)));
        verify("bad.jpg".equals(practice.imageFile()) && Files.isRegularFile(Path.of("frontend/images", practice.imageFile())));
        verify(updatedCatalog.questions().stream().filter(q -> q.musicClip() != null).count() == 5);
        String[] songImages = {"네온.webp", "ETA.jpg", "오늘만.jpg", "잘지내자.jpg", "애프터스쿨.jpg"};
        for (int n = 1; n <= 5; n++) {
            var song = updatedCatalog.find("C1", n).orElseThrow();
            verify(java.util.Objects.equals(songImages[n - 1], song.imageFile()));
            var hints = song.musicClip().hints();
            verify(hints.size() == 3);
            for (int i = 0; i < 3; i++) verify(hints.get(i).endSeconds() - hints.get(i).startSeconds() == (i + 1) * 2);
        }
        verify(updatedCatalog.find("C1Q1").orElseThrow().matchesAnswer("NEON") && updatedCatalog.find("C1Q1").orElseThrow().musicClip().videoId().equals("uSQD0SdxvE4"));
        String[] songAnswers = {"ETA", "오늘만 I Love You", "잘 지내자 우리", "After School"};
        String[] songAliases = {"이티에이", "오늘만아이러브유", "잘지내자우리", "애프터스쿨"};
        String[] songVideos = {"XCkpalH6Ppk", "XVrO_3lnbig", "MbSAeRQl0Xw", "psoyfapc_nc"};
        String[] previousSongs = {"Mad at Disney", "Cruel Summer", "내게 남은 사랑을 드릴게요", "My Way"};
        int[] loopStarts = {0, 42, 79, 40};
        int[] loopDurations = {20, 69, 40, 20};
        for (int i = 0; i < songAnswers.length; i++) {
            var song = updatedCatalog.find("C1", i + 2).orElseThrow();
            verify(song.matchesAnswer(songAnswers[i]) && song.matchesAnswer(songAliases[i]));
            verify(!song.matchesAnswer(previousSongs[i]));
            verify(song.musicClip().videoId().equals(songVideos[i]));
            verify(song.musicClip().loopHint().equals(new QuestionCatalog.MusicHint(loopStarts[i], loopStarts[i] + loopDurations[i])));
        }
        verify(updatedCatalog.find("C1Q1").orElseThrow().musicClip().loopHint().equals(new QuestionCatalog.MusicHint(40, 60)));
        var blankMeme = updatedCatalog.find("C2Q2").orElseThrow();
        verify(blankMeme.matchesAnswer("영원") && blankMeme.imageFile().equals("영원.jpg") && blankMeme.musicClip() == null);
        verify(!blankMeme.prompt().contains("영원") && blankMeme.prompt().split("\\[ \\? \\]", -1).length == 3);
        var foodMeme = updatedCatalog.find("C2Q3").orElseThrow();
        verify(foodMeme.matchesAnswer("머랭롤") && foodMeme.imageFile().equals("C2Q2.jpg") && foodMeme.musicClip() == null);
        var emojiMeme = updatedCatalog.find("C2Q5").orElseThrow();
        verify(emojiMeme.matchesAnswer("🤨") && !emojiMeme.matchesAnswer("😒") && emojiMeme.imageFile().equals("아이찡.png"));
        var images = QuestionCatalog.load(Path.of("outputs/questions.json")).questions().stream().filter(q -> q.imageFile() != null).toList();
        verify(images.size() == 20);
        for (var question : images) verify(Files.isRegularFile(Path.of("frontend/images", question.imageFile())));
        var movieHint = updatedCatalog.find("C4Q5").orElseThrow();
        verify(movieHint.matchesAnswer("피아니스트") && movieHint.imageFile().equals("피아니스트1.jpg"));
        verify(movieHint.additionalImageFile().equals("피아니스트2.png") && Files.isRegularFile(Path.of("frontend/images", movieHint.additionalImageFile())));
        rejects(() -> QuestionCatalog.fromJson(source.replace("C2Q2.jpg", "../C2Q2.jpg")), "invalid image filename");
        var productionCatalog = QuestionCatalog.load(Path.of("outputs/questions.json"));
        verify(productionCatalog.categories().stream().anyMatch(c -> c.id().equals("C3") && c.name().equals("인물")));
        String[] portraitAnswers = {"유영우", "양의지", "다리오아모데이", "로렌탄", "리누스 토르발스"};
        String[] portraitFiles = {"유영우.webp", "양의지.jpeg", "다리오아모데이.webp", "maxresdefault.jpg", "images.jpg"};
        for (int i = 0; i < portraitAnswers.length; i++) {
            var portrait = productionCatalog.find("C3", i + 1).orElseThrow();
            verify(portrait.matchesAnswer(portraitAnswers[i]) && portrait.imageFile().equals(portraitFiles[i]) && portrait.musicClip() == null);
        }
        String production = Files.readString(Path.of("outputs/questions.json"));
        var bonus = QuestionCatalog.fromJson(production).findBonus("BQ1").orElseThrow();
        verify(bonus.imageFiles().size() == 5);
        verify(bonus.imageFiles().stream().distinct().count() == 5);
        for (String filename : bonus.imageFiles()) verify(Files.isRegularFile(Path.of("frontend/images", filename)));
        rejects(() -> QuestionCatalog.fromJson(production.replace("도훈코치님.png", "../도훈코치님.png")), "invalid image filename");
        verify(bonus.matchesAnswer("김도훈 정유진 정예진 성민주 한기철"));
        verify(bonus.matchesAnswer("한기철정예진성민주정유진김도훈"));
        verify(bonus.matchesAnswer("정예진, 한기철, 김도훈, 정유진, 성민주"));
        verify(!bonus.matchesAnswer("김도훈 정유진 정예진 성민주"));
        verify(!bonus.matchesAnswer("김도훈김도훈김도훈김도훈김도훈"));
        verify(!catalog.find("C1Q1").orElseThrow().matchesAnswer("11"));
        rejects(() -> QuestionCatalog.fromJson(real, true), "임시 문제");
        try { catalog.categories().clear(); throw new AssertionError(); } catch (UnsupportedOperationException expected) { passed++; }
        try { catalog.find("C1Q1").orElseThrow().acceptedAnswers().clear(); throw new AssertionError(); } catch (UnsupportedOperationException expected) { passed++; }
        try { QuestionCatalog.load(Path.of("missing.json")); throw new AssertionError(); } catch (java.io.IOException e) { verify(e.getMessage().contains("파일 읽기 실패")); }
        System.out.println("PASS: " + passed + "개 검증");
    }
}
