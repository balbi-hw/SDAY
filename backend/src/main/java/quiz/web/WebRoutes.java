package quiz.web;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.*;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import quiz.QuestionCatalog;
import quiz.GameEngine;

@RestController
public class WebRoutes {
    public static final String COOKIE = "quiz_host_session";
    private final HostAccess access;
    private final QuestionCatalog catalog;
    private final ObjectMapper mapper;
    private final GameEngine engine;
    public WebRoutes(HostAccess access, QuestionCatalog catalog, ObjectMapper mapper, GameEngine engine) {
        this.access = access; this.catalog = catalog; this.mapper = mapper; this.engine = engine;
    }

    @GetMapping({"/", "/index.html"})
    ResponseEntity<?> root() { return redirect("/player"); }
    @GetMapping({"/player", "/player/"})
    ResponseEntity<?> player() { return asset("index.html", MediaType.TEXT_HTML); }
    @GetMapping({"/host", "/host/"})
    ResponseEntity<?> host(HttpServletRequest request) {
        return access.valid(cookie(request)) ? redirect("/host/admin") : asset("host-login.html", MediaType.TEXT_HTML);
    }
    @GetMapping({"/host/admin", "/host/admin/"})
    ResponseEntity<?> admin(HttpServletRequest request) {
        return access.valid(cookie(request)) ? asset("index.html", MediaType.TEXT_HTML) : redirect("/host");
    }
    @GetMapping({"/{file:[a-zA-Z0-9-]+\\.js}", "/components/{file:[a-zA-Z0-9-]+\\.js}", "/lib/{file:[a-zA-Z0-9-]+\\.js}", "/styles.css"})
    ResponseEntity<?> staticAsset(HttpServletRequest request) {
        String path = request.getServletPath().substring(1);
        return asset(path, MediaType.parseMediaType(path.endsWith(".css") ? "text/css" : "text/javascript"));
    }

    // Public theme assets are intentionally restricted to these seven backgrounds.
    private static final List<String> BACKGROUND_FILES = List.of("배경1.png", "배경2.png", "배경3.webp", "배경4.png", "배경5.png", "배경6.png", "배경7.png");

    @GetMapping("/api/background/{index}")
    ResponseEntity<?> backgroundImage(@PathVariable int index) {
        if (index < 1 || index > BACKGROUND_FILES.size()) return ResponseEntity.notFound().build();
        String filename = BACKGROUND_FILES.get(index - 1);
        var resource = new ClassPathResource("web/images/" + filename);
        var type = filename.endsWith(".webp") ? MediaType.parseMediaType("image/webp") : MediaType.IMAGE_PNG;
        return resource.exists() ? ResponseEntity.ok().contentType(type)
                .cacheControl(CacheControl.maxAge(java.time.Duration.ofDays(1)).cachePublic()).body(resource)
                : ResponseEntity.notFound().build();
    }

    @GetMapping("/api/question-image/{questionId}")
    ResponseEntity<?> questionImage(@PathVariable String questionId) {
        var question = catalog.findAny(questionId).orElse(null);
        if (question == null || question.imageFile() == null || !engine.snapshot().canRevealQuestionImage(question)) return ResponseEntity.notFound().build();
        return questionImageAsset(question.imageFile());
    }

    @GetMapping("/api/question-image/{questionId}/{index}")
    ResponseEntity<?> galleryImage(@PathVariable String questionId, @PathVariable int index) {
        if (!engine.snapshot().usedQuestions().contains(questionId)) return ResponseEntity.notFound().build();
        var question = catalog.findBonus(questionId).orElse(null);
        if (question == null || index < 0 || index >= question.imageFiles().size()) return ResponseEntity.notFound().build();
        return questionImageAsset(question.imageFiles().get(index));
    }

    @GetMapping("/api/question-hint/{questionId}")
    ResponseEntity<?> additionalImage(@PathVariable String questionId) {
        var state = engine.snapshot();
        var selected = state.selectedQuestion();
        if (selected == null || !selected.id().equals(questionId) || !selected.additionalImageRevealed())
            return ResponseEntity.notFound().build();
        var question = catalog.find(questionId).orElse(null);
        if (question == null || question.additionalImageFile() == null || !state.canRevealQuestionImage(question)) return ResponseEntity.notFound().build();
        return questionImageAsset(question.additionalImageFile());
    }

    private ResponseEntity<?> questionImageAsset(String filename) {
        // Once a question is revealed, its immutable image can be reused by this browser.
        var resource = new ClassPathResource("web/images/" + filename);
        var imageType = filename.endsWith(".png") ? MediaType.IMAGE_PNG
                : filename.endsWith(".webp") ? MediaType.parseMediaType("image/webp") : MediaType.IMAGE_JPEG;
        return resource.exists() ? ResponseEntity.ok().contentType(imageType).cacheControl(CacheControl.maxAge(java.time.Duration.ofMinutes(10)).cachePrivate()).body(resource)
                : ResponseEntity.notFound().build();
    }

    @GetMapping("/reaction-skull.jpg")
    ResponseEntity<?> reactionSkull() {
        var resource = new ClassPathResource("web/images/reaction-skull.jpg");
        return ResponseEntity.ok().contentType(MediaType.IMAGE_JPEG)
                .cacheControl(CacheControl.maxAge(java.time.Duration.ofDays(1)).cachePublic()).body(resource);
    }

    @PostMapping("/api/host/login")
    ResponseEntity<?> login(@RequestBody String body, HttpServletRequest request, HttpServletResponse response) {
        if (!sameOrigin(request)) return error(403, "허용되지 않은 요청입니다.");
        if (body.length() > 4096) return error(400, "잘못된 로그인 요청입니다.");
        try {
            JsonNode input = mapper.readTree(body);
            if (!input.path("password").isTextual()) return error(400, "비밀번호를 입력해주세요.");
            String token = access.login(input.get("password").asText(), request.getRemoteAddr());
            response.addHeader("Set-Cookie", ResponseCookie.from(COOKIE, token).httpOnly(true).sameSite("Strict")
                    .secure(request.isSecure()).path("/").maxAge(8 * 60 * 60).build().toString());
            return ResponseEntity.ok(Map.of("redirectTo", "/host/admin"));
        } catch (HostAccess.LoginException e) {
            return switch (e.getMessage()) {
                case "HOST_NOT_CONFIGURED" -> error(503, "진행자 비밀번호가 설정되지 않았습니다.");
                case "RATE_LIMITED" -> error(429, "로그인 시도가 많습니다. 잠시 후 다시 시도해주세요.");
                default -> error(401, "비밀번호가 올바르지 않습니다.");
            };
        } catch (Exception e) { return error(400, "잘못된 로그인 요청입니다."); }
    }

    @PostMapping("/api/host/logout")
    ResponseEntity<?> logout(HttpServletRequest request, HttpServletResponse response) {
        if (!sameOrigin(request)) return error(403, "허용되지 않은 요청입니다.");
        access.logout(cookie(request));
        response.addHeader("Set-Cookie", ResponseCookie.from(COOKIE, "").httpOnly(true).sameSite("Strict")
                .path("/").maxAge(0).build().toString());
        return ResponseEntity.ok(Map.of("redirectTo", "/host"));
    }

    @GetMapping("/api/player/catalog")
    Object playerCatalog() { return publicCatalog(catalog); }
    @GetMapping("/api/host/catalog")
    ResponseEntity<?> hostCatalog(HttpServletRequest request) {
        return access.valid(cookie(request)) ? ResponseEntity.ok(hostCatalog(catalog))
                : error(401, "진행자 로그인이 필요합니다.");
    }
    static Map<String, Object> hostCatalog(QuestionCatalog catalog) {
        Map<String, Object> result = new HashMap<>(publicCatalog(catalog));
        Map<String, Object> clips = new HashMap<>();
        var musicQuestions = new ArrayList<>(catalog.questions());
        catalog.practiceQuestion().ifPresent(musicQuestions::add);
        for (var question : musicQuestions) {
            var clip = question.musicClip();
            if (clip == null) continue;
            List<Map<String, Object>> hints = new ArrayList<>();
            for (int i = 0; i < clip.hints().size(); i++) {
                var hint = clip.hints().get(i);
                Map<String, Object> view = new HashMap<>();
                view.put("startSeconds", hint.startSeconds());
                view.put("endSeconds", hint.endSeconds());
                if (question.id().matches("[A-Za-z0-9_-]+") && musicResource(question.id(), i + 1).exists()) {
                    view.put("audioUrl", "/api/host/music/" + question.id() + "/" + (i + 1));
                }
                hints.add(view);
            }
            Map<String, Object> loop = new HashMap<>();
            loop.put("startSeconds", clip.loopHint().startSeconds());
            loop.put("endSeconds", clip.loopHint().endSeconds());
            if (question.id().matches("[A-Za-z0-9_-]+") && musicResource(question.id(), "loop").exists()) {
                loop.put("audioUrl", "/api/host/music/" + question.id() + "/loop");
            }
            clips.put(question.id(), Map.of("videoId", clip.videoId(), "startSeconds", clip.startSeconds(),
                    "endSeconds", clip.endSeconds(), "hints", hints, "loopHint", loop));
        }
        result.put("musicClips", clips);
        return result;
    }

    private static ClassPathResource musicResource(String questionId, int part) {
        return musicResource(questionId, String.valueOf(part));
    }
    private static ClassPathResource musicResource(String questionId, String part) {
        return new ClassPathResource("web/audio/" + questionId + "-" + part + ".mp3");
    }

    @GetMapping("/api/host/music/{questionId}/{part}")
    ResponseEntity<?> hostMusic(@PathVariable String questionId, @PathVariable String part, HttpServletRequest request) {
        if (!access.valid(cookie(request))) return error(401, "진행자 로그인이 필요합니다.");
        if (!questionId.matches("[A-Za-z0-9_-]+")) return ResponseEntity.notFound().build();
        var question = catalog.findAny(questionId).orElse(null);
        if (question == null || question.musicClip() == null ||
                !(part.equals("loop") || (part.matches("[1-3]") && Integer.parseInt(part) <= question.musicClip().hints().size())))
            return ResponseEntity.notFound().build();
        var resource = musicResource(questionId, part);
        return resource.exists() ? ResponseEntity.ok().contentType(MediaType.parseMediaType("audio/mpeg"))
                .cacheControl(CacheControl.noStore()).body(resource) : ResponseEntity.notFound().build();
    }

    static Map<String, Object> publicCatalog(QuestionCatalog catalog) {
        return Map.of("categories", catalog.categories(), "questions", catalog.questions().stream()
                  .map(q -> Map.of("id", q.id(), "categoryId", q.categoryId(), "number", q.number(), "points", q.points())).toList(),
                "practiceQuestions", catalog.practiceQuestion().stream()
                  .map(q -> Map.of("id", q.id(), "categoryId", q.categoryId(), "number", q.number(), "points", q.points())).toList(),
                "bonusQuestions", catalog.bonusQuestions().stream()
                  .map(q -> Map.of("id", q.id(), "categoryId", q.categoryId(), "number", q.number(), "points", q.points())).toList());
    }
    public static String cookie(HttpServletRequest request) {
        if (request.getCookies() == null) return null;
        return Arrays.stream(request.getCookies()).filter(c -> c.getName().equals(COOKIE)).map(Cookie::getValue).findFirst().orElse(null);
    }
    private boolean sameOrigin(HttpServletRequest request) {
        return (request.getScheme() + "://" + request.getHeader("Host")).equals(request.getHeader("Origin"));
    }
    private ResponseEntity<?> asset(String path, MediaType type) {
        var resource = new ClassPathResource("web/" + path);
        return resource.exists() ? ResponseEntity.ok().contentType(type).cacheControl(CacheControl.noStore()).body(resource)
                : ResponseEntity.notFound().build();
    }
    private ResponseEntity<?> redirect(String target) { return ResponseEntity.status(303).header("Location", target).build(); }
    private ResponseEntity<?> error(int code, String message) { return ResponseEntity.status(code).body(Map.of("message", message)); }
}
