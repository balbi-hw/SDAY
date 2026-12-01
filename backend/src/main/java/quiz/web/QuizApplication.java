package quiz.web;

import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import quiz.GameEngine;
import quiz.QuestionCatalog;

@SpringBootApplication
public class QuizApplication {
    public static void main(String[] args) { SpringApplication.run(QuizApplication.class, args); }

    @Bean
    QuestionCatalog questionCatalog() throws Exception {
        String configured = System.getenv("QUESTIONS_PATH");
        if (configured != null && !configured.isBlank()) return QuestionCatalog.load(Path.of(configured));
        try (var input = getClass().getResourceAsStream("/questions.json")) {
            if (input == null) throw new IllegalStateException("문제 데이터가 없습니다.");
            return QuestionCatalog.fromJson(new String(input.readAllBytes(), StandardCharsets.UTF_8));
        }
    }

    @Bean(destroyMethod = "close")
    GameEngine gameEngine(QuestionCatalog catalog) { return new GameEngine(catalog); }
}
