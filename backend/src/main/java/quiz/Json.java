package quiz;

import java.util.*;

/** Strict JSON reader. Keeps stage one runnable using only Java 21. */
final class Json {
    private final String source;
    private int pos;
    private Json(String source) { this.source = source; }
    static Object parse(String source) {
        var reader = new Json(source);
        Object value = reader.value(0);
        reader.space();
        if (reader.pos != source.length()) throw reader.error();
        return value;
    }
    private IllegalArgumentException error() { return new IllegalArgumentException("JSON 해석 오류: 위치 " + pos); }
    private void space() { while (pos < source.length() && " \t\r\n".indexOf(source.charAt(pos)) >= 0) pos++; }
    private boolean take(char c) { space(); if (pos < source.length() && source.charAt(pos) == c) { pos++; return true; } return false; }
    private void require(char c) { if (!take(c)) throw error(); }
    private Object value(int depth) {
        if (depth > 64) throw error();
        space();
        if (pos >= source.length()) throw error();
        char c = source.charAt(pos);
        if (c == '"') return string();
        if (take('{')) {
            Map<String,Object> result = new LinkedHashMap<>();
            if (take('}')) return result;
            do {
                space(); String key = string(); require(':');
                if (result.containsKey(key)) throw error();
                result.put(key, value(depth + 1));
            } while (take(','));
            require('}'); return result;
        }
        if (take('[')) {
            List<Object> result = new ArrayList<>();
            if (take(']')) return result;
            do { result.add(value(depth + 1)); } while (take(','));
            require(']'); return result;
        }
        for (String literal : List.of("true", "false", "null")) {
            if (source.startsWith(literal, pos)) { pos += literal.length(); return literal.equals("null") ? null : Boolean.valueOf(literal); }
        }
        var matcher = java.util.regex.Pattern.compile("-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?(?:[eE][+-]?[0-9]+)?").matcher(source);
        matcher.region(pos, source.length());
        if (!matcher.lookingAt()) throw error();
        pos = matcher.end(); return new java.math.BigDecimal(matcher.group());
    }
    private String string() {
        if (pos >= source.length() || source.charAt(pos++) != '"') throw error();
        StringBuilder result = new StringBuilder();
        while (pos < source.length()) {
            char c = source.charAt(pos++);
            if (c == '"') return result.toString();
            if (c < 32) throw error();
            if (c == '\\') {
                if (pos >= source.length()) throw error();
                c = source.charAt(pos++);
                switch (c) {
                    case '"', '\\', '/' -> result.append(c);
                    case 'b' -> result.append('\b');
                    case 'f' -> result.append('\f');
                    case 'n' -> result.append('\n');
                    case 'r' -> result.append('\r');
                    case 't' -> result.append('\t');
                    case 'u' -> {
                        if (pos + 4 > source.length()) throw error();
                        try { result.append((char)Integer.parseInt(source.substring(pos, pos + 4), 16)); }
                        catch (NumberFormatException e) { throw error(); }
                        pos += 4;
                    }
                    default -> throw error();
                }
            } else result.append(c);
        }
        throw error();
    }
}
