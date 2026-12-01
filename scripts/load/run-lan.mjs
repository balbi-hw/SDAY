// Run on a separate Windows PC with Node 22+ and k6 installed.
// HOST_PASSWORD must match the server's host password.
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Bundled copy of quiz.k6.js. Update this constant when the k6 scenario changes.
const K6_SCRIPT_BASE64 = 'aW1wb3J0IHsgV2ViU29ja2V0IH0gZnJvbSAnazYvd2Vic29ja2V0cyc7CmltcG9ydCB7IENvdW50ZXIsIFJhdGUsIFRyZW5kIH0gZnJvbSAnazYvbWV0cmljcyc7CmltcG9ydCB7IHNldEludGVydmFsLCBjbGVhckludGVydmFsLCBzZXRUaW1lb3V0LCBjbGVhclRpbWVvdXQgfSBmcm9tICdrNi90aW1lcnMnOwoKZnVuY3Rpb24gbnVtYmVyKG5hbWUsIGZhbGxiYWNrLCBtaW4pIHsKICBjb25zdCB2YWx1ZSA9IE51bWJlcihfX0VOVltuYW1lXSB8fCBmYWxsYmFjayk7CiAgaWYgKCFOdW1iZXIuaXNGaW5pdGUodmFsdWUpIHx8IHZhbHVlIDwgbWluKSB0aHJvdyBuZXcgRXJyb3IoYCR7bmFtZX0gbXVzdCBiZSA+PSAke21pbn1gKTsKICByZXR1cm4gdmFsdWU7Cn0KY29uc3QgdXNlcnMgPSBudW1iZXIoJ1VTRVJTJywgNjAsIDEpOwppZiAoIU51bWJlci5pc0ludGVnZXIodXNlcnMpKSB0aHJvdyBuZXcgRXJyb3IoJ1VTRVJTIG11c3QgYmUgYW4gaW50ZWdlcicpOwpjb25zdCBzZWNvbmRzID0gbnVtYmVyKCdTRUNPTkRTJywgNjAwLCAzMCk7CmNvbnN0IHdhcm11cCA9IG51bWJlcignV0FSTVVQX1NFQ09ORFMnLCAxMCwgMikgKiAxMDAwOwpjb25zdCBkcmFpbiA9IG51bWJlcignRFJBSU5fU0VDT05EUycsIDEwLCAyKSAqIDEwMDA7CmlmICh3YXJtdXAgKyBkcmFpbiA+PSBzZWNvbmRzICogMTAwMCkgdGhyb3cgbmV3IEVycm9yKCdTRUNPTkRTIG11c3QgZXhjZWVkIHdhcm11cCArIGRyYWluJyk7CmNvbnN0IGNoYXRJbnRlcnZhbCA9IG51bWJlcignQ0hBVF9JTlRFUlZBTF9NUycsIDMwMDAsIDExMDApOwpjb25zdCBhbnN3ZXJJbnRlcnZhbCA9IG51bWJlcignQU5TV0VSX0lOVEVSVkFMX01TJywgMjAwLCAxMDApOwpjb25zdCBhbnN3ZXJUZXh0ID0gX19FTlYuQU5TV0VSX1RFWFQgfHwgJ19fTE9BRF9URVNUX1dST05HX18nOwppZiAoYW5zd2VyVGV4dC5sZW5ndGggPiA1MCkgdGhyb3cgbmV3IEVycm9yKCdBTlNXRVJfVEVYVCBtdXN0IGJlIGF0IG1vc3QgNTAgY2hhcmFjdGVycycpOwpjb25zdCB1cmwgPSBfX0VOVi5TRVJWRVJfVVJMIHx8ICd3czovLzEyNy4wLjAuMTozMDAwL3dzJzsKaWYgKCEvXndzcz86XC9cLy8udGVzdCh1cmwpKSB0aHJvdyBuZXcgRXJyb3IoJ1NFUlZFUl9VUkwgbXVzdCBzdGFydCB3aXRoIHdzOi8vIG9yIHdzczovLycpOwoKY29uc3Qgam9pbmVkID0gbmV3IENvdW50ZXIoJ3F1aXpfam9pbmVkJyk7CmNvbnN0IGxhdGUgPSBuZXcgQ291bnRlcigncXVpel9sYXRlX2pvaW5zJyk7CmNvbnN0IGVycm9ycyA9IG5ldyBDb3VudGVyKCdxdWl6X2Vycm9ycycpOwpjb25zdCBkaXNjb25uZWN0cyA9IG5ldyBDb3VudGVyKCdxdWl6X3VuZXhwZWN0ZWRfZGlzY29ubmVjdHMnKTsKY29uc3QgdGltZW91dHMgPSBuZXcgQ291bnRlcigncXVpel9yZXF1ZXN0X3RpbWVvdXRzJyk7CmNvbnN0IHNlbnQgPSBuZXcgQ291bnRlcigncXVpel9wdWJsaWNfc2VudCcpOwpjb25zdCByZWNlaXZlZCA9IG5ldyBDb3VudGVyKCdxdWl6X3B1YmxpY19yZWNlaXZlZCcpOwpjb25zdCBkdXBsaWNhdGVzID0gbmV3IENvdW50ZXIoJ3F1aXpfZHVwbGljYXRlX21lc3NhZ2VzJyk7CmNvbnN0IGFuc3dlclJlc3VsdHMgPSBuZXcgQ291bnRlcigncXVpel9hbnN3ZXJfcmVzdWx0cycpOwpjb25zdCByb3VuZHMgPSBuZXcgQ291bnRlcigncXVpel9yb3VuZHNfb2JzZXJ2ZWQnKTsKY29uc3QgcmVzdWx0cyA9IG5ldyBDb3VudGVyKCdxdWl6X2ZpbmFsX3Jlc3VsdHNfb2JzZXJ2ZWQnKTsKY29uc3QgcmVqZWN0ZWQgPSBuZXcgQ291bnRlcigncXVpel9ydWxlX3JlamVjdGlvbnMnKTsKY29uc3Qgc3VjY2VzcyA9IG5ldyBSYXRlKCdxdWl6X2pvaW5fc3VjY2VzcycpOwpjb25zdCBsYXRlbmN5ID0gbmV3IFRyZW5kKCdxdWl6X3JlcXVlc3RfbXMnLCB0cnVlKTsKY29uc3QgYnJvYWRjYXN0ID0gbmV3IFRyZW5kKCdxdWl6X2Jyb2FkY2FzdF9tcycsIHRydWUpOwoKZXhwb3J0IGNvbnN0IG9wdGlvbnMgPSB7CiAgc2NlbmFyaW9zOiB7CiAgICBwYXJ0aWNpcGFudHM6IHsKICAgICAgZXhlY3V0b3I6ICdwZXItdnUtaXRlcmF0aW9ucycsCiAgICAgIHZ1czogdXNlcnMsCiAgICAgIGl0ZXJhdGlvbnM6IDEsCiAgICAgIG1heER1cmF0aW9uOiBgJHtzZWNvbmRzICsgMzB9c2AsCiAgICAgIGdyYWNlZnVsU3RvcDogJzVzJywKICAgIH0sCiAgfSwKICBzdW1tYXJ5VHJlbmRTdGF0czogWydhdmcnLCAnbWVkJywgJ3AoOTUpJywgJ3AoOTkpJywgJ21heCddLAogIHRocmVzaG9sZHM6IHsKICAgIHF1aXpfam9pbl9zdWNjZXNzOiBbJ3JhdGU9PTEnXSwKICAgIHF1aXpfam9pbmVkOiBbYGNvdW50PT0ke3VzZXJzfWBdLAogICAgcXVpel9lcnJvcnM6IFsnY291bnQ9PTAnXSwKICAgIHF1aXpfbGF0ZV9qb2luczogWydjb3VudD09MCddLAogICAgcXVpel91bmV4cGVjdGVkX2Rpc2Nvbm5lY3RzOiBbJ2NvdW50PT0wJ10sCiAgICBxdWl6X3JlcXVlc3RfdGltZW91dHM6IFsnY291bnQ9PTAnXSwKICAgIHF1aXpfZHVwbGljYXRlX21lc3NhZ2VzOiBbJ2NvdW50PT0wJ10sCiAgICBxdWl6X3B1YmxpY19zZW50OiBbJ2NvdW50PjAnXSwKICAgIHF1aXpfcmVxdWVzdF9tczogWydwKDk1KTwzMDAnLCAncCg5OSk8MTAwMCddLAogICAgcXVpel9icm9hZGNhc3RfbXM6IFsncCg5NSk8MzAwJywgJ3AoOTkpPDEwMDAnXSwKICB9LAp9OwoKZXhwb3J0IGZ1bmN0aW9uIHNldHVwKCkgewogIGNvbnN0IHJ1biA9IERhdGUubm93KCkudG9TdHJpbmcoMzYpOwogIGNvbnNvbGUubG9nKAogICAgYFJ1biAke3J1bn06ICR7dXNlcnN9IHBhcnRpY2lwYW50cyAtPiAke3VybH0uIE9wZW4gYSBxdWVzdGlvbiBtYW51YWxseSBhZnRlciAke3dhcm11cCAvIDEwMDB9cy5gLAogICk7CiAgcmV0dXJuIHsgcnVuLCBzdGFydDogRGF0ZS5ub3coKSB9Owp9CgpleHBvcnQgZGVmYXVsdCBmdW5jdGlvbiAodGVzdCkgewogIGNvbnN0IGVuZCA9IHRlc3Quc3RhcnQgKyBzZWNvbmRzICogMTAwMDsKICBjb25zdCBhY3RpdmVBdCA9IHRlc3Quc3RhcnQgKyB3YXJtdXA7CiAgY29uc3Qgc3RvcFNlbmRpbmcgPSBlbmQgLSBkcmFpbjsKICBjb25zdCBwZW5kaW5nID0gbmV3IE1hcCgpOwogIGNvbnN0IGFuc3dlcmVkID0gbmV3IFNldCgpOwogIGNvbnN0IHNlZW4gPSBuZXcgU2V0KCk7CiAgbGV0IHNlcXVlbmNlID0gMCwKICAgIGFkbWl0dGVkID0gZmFsc2UsCiAgICBjb21wbGV0ZWQgPSBmYWxzZSwKICAgIHBoYXNlID0gJycsCiAgICByb3VuZElkID0gMDsKICBsZXQgbGFzdFZlcnNpb24gPSAtMSwKICAgIGFuc3dlclJvdW5kID0gMCwKICAgIGF0dGVtcHRzID0gMCwKICAgIG5leHRBbnN3ZXIgPSAwOwogIGxldCBuZXh0Q2hhdCA9IGFjdGl2ZUF0ICsgKCgoX19WVSAtIDEpICUgdXNlcnMpICogY2hhdEludGVydmFsKSAvIHVzZXJzOwogIGxldCBsYXN0TG9nZ2VkUGhhc2UgPSAnJywKICAgIGZpbmFsU2VlbiA9IGZhbHNlOwogIGxldCB0aWNrLCBkZWFkbGluZTsKICAvLyBaZXJvIHNhbXBsZXMgZW5zdXJlIGlkbGUgZXJyb3IgY291bnRlcnMgc3RpbGwgZXhpc3QgaW4gcmVwb3J0cy90aHJlc2hvbGRzLgogIGZvciAoY29uc3QgbWV0cmljIG9mIFsKICAgIGVycm9ycywKICAgIGxhdGUsCiAgICBkaXNjb25uZWN0cywKICAgIHRpbWVvdXRzLAogICAgZHVwbGljYXRlcywKICAgIHNlbnQsCiAgICByZWNlaXZlZCwKICAgIGFuc3dlclJlc3VsdHMsCiAgICByb3VuZHMsCiAgICByZXN1bHRzLAogICAgcmVqZWN0ZWQsCiAgICBqb2luZWQsCiAgXSkKICAgIG1ldHJpYy5hZGQoMCk7CiAgY29uc3Qgc29ja2V0ID0gbmV3IFdlYlNvY2tldCh1cmwpOwoKICBmdW5jdGlvbiBzZW5kKHR5cGUsIHBheWxvYWQgPSB7fSwgcm91bmQpIHsKICAgIGNvbnN0IHJlcXVlc3RJZCA9IGAke3Rlc3QucnVufS0ke19fVlV9LSR7KytzZXF1ZW5jZX1gOwogICAgcGVuZGluZy5zZXQocmVxdWVzdElkLCB7IHR5cGUsIGF0OiBEYXRlLm5vdygpIH0pOwogICAgc29ja2V0LnNlbmQoSlNPTi5zdHJpbmdpZnkoeyB0eXBlLCByZXF1ZXN0SWQsIHBheWxvYWQsIC4uLihyb3VuZCA/IHsgcm91bmRJZDogcm91bmQgfSA6IHt9KSB9KSk7CiAgfQogIGZ1bmN0aW9uIG1lc3NhZ2UodHlwZSkgewogICAgLy8gVGltZXN0YW1wIGlzIGZyb20gdGhpcyBsb2FkLWdlbmVyYXRvciBQQywgbm90IHRoZSBzZXJ2ZXIgY2xvY2suCiAgICBjb25zdCB0ZXh0ID0gYGs2fCR7dGVzdC5ydW59fCR7X19WVX18JHtzZXF1ZW5jZSArIDF9fCR7RGF0ZS5ub3coKX18JHt0eXBlID09PSAnQ0hBVCcgPyAnY2hhdCcgOiBhbnN3ZXJUZXh0fWA7CiAgICBzZW50LmFkZCgxKTsKICAgIHNlbmQodHlwZSwgdHlwZSA9PT0gJ0NIQVQnID8geyBtZXNzYWdlOiB0ZXh0IH0gOiB7IGFuc3dlcjogdGV4dCB9LCByb3VuZElkKTsKICB9CiAgZnVuY3Rpb24gZmluaXNoKGV4cGVjdGVkKSB7CiAgICBpZiAoY29tcGxldGVkKSByZXR1cm47CiAgICBjb21wbGV0ZWQgPSB0cnVlOwogICAgY2xlYXJJbnRlcnZhbCh0aWNrKTsKICAgIGNsZWFyVGltZW91dChkZWFkbGluZSk7CiAgICAvLyBVbmFuc3dlcmVkIHdvcmsgbXVzdCBub3QgZGlzYXBwZWFyIHdoZW4gYSBjb25uZWN0aW9uIGNsb3Nlcy4KICAgIHRpbWVvdXRzLmFkZChwZW5kaW5nLnNpemUpOwogICAgcGVuZGluZy5jbGVhcigpOwogICAgaWYgKCFhZG1pdHRlZCkgc3VjY2Vzcy5hZGQoZmFsc2UpOwogICAgaWYgKCFleHBlY3RlZCkgZGlzY29ubmVjdHMuYWRkKDEpOwogIH0KICBmdW5jdGlvbiBmYWlsKGNvZGUpIHsKICAgIGVycm9ycy5hZGQoMSwgeyBjb2RlIH0pOwogICAgaWYgKF9fVlUgPT09IDEpIGNvbnNvbGUud2FybihgU2VydmVyIGVycm9yOiAke2NvZGV9YCk7CiAgfQoKICBzb2NrZXQuYWRkRXZlbnRMaXN0ZW5lcignb3BlbicsICgpID0+IHsKICAgIHNlbmQoJ0pPSU4nLCB7IG5pY2tuYW1lOiBgazYtJHt0ZXN0LnJ1bn0tJHtfX1ZVfWAsIHRlYW1JZDogYFQkeygoX19WVSAtIDEpICUgOSkgKyAxfWAgfSk7CiAgfSk7CiAgc29ja2V0LmFkZEV2ZW50TGlzdGVuZXIoJ21lc3NhZ2UnLCAoeyBkYXRhIH0pID0+IHsKICAgIGxldCBldmVudDsKICAgIHRyeSB7CiAgICAgIGV2ZW50ID0gSlNPTi5wYXJzZShkYXRhKTsKICAgIH0gY2F0Y2ggewogICAgICBmYWlsKCdJTlZBTElEX0pTT04nKTsKICAgICAgcmV0dXJuOwogICAgfQogICAgY29uc3QgYm9keSA9IGV2ZW50LnBheWxvYWQgfHwge307CiAgICBpZiAoZXZlbnQudHlwZSA9PT0gJ0pPSU5FRCcgJiYgIWFkbWl0dGVkKSB7CiAgICAgIGFkbWl0dGVkID0gdHJ1ZTsKICAgICAgam9pbmVkLmFkZCgxKTsKICAgICAgc3VjY2Vzcy5hZGQodHJ1ZSk7CiAgICAgIGlmIChEYXRlLm5vdygpID49IGFjdGl2ZUF0KSBsYXRlLmFkZCgxKTsKICAgICAgc2VuZCgnR0VUX1NUQVRFJyk7CiAgICB9CiAgICBjb25zdCByZXF1ZXN0ID0gcGVuZGluZy5nZXQoZXZlbnQucmVxdWVzdElkKTsKICAgIGlmIChyZXF1ZXN0ICYmIGV2ZW50LnR5cGUgIT09ICdBTlNXRVJfUkVDRUlWRUQnKSB7CiAgICAgIGxhdGVuY3kuYWRkKERhdGUubm93KCkgLSByZXF1ZXN0LmF0LCB7IGNvbW1hbmQ6IHJlcXVlc3QudHlwZSB9KTsKICAgICAgcGVuZGluZy5kZWxldGUoZXZlbnQucmVxdWVzdElkKTsKICAgICAgaWYgKGV2ZW50LnR5cGUgPT09ICdBTlNXRVJfUkVTVUxUJykgewogICAgICAgIGFuc3dlclJlc3VsdHMuYWRkKDEpOwogICAgICAgIGFuc3dlcmVkLmFkZChldmVudC5yZXF1ZXN0SWQpOwogICAgICB9CiAgICAgIC8vIFBoYXNlIGNoYW5nZXMgY2FuIGxlZ2l0aW1hdGVseSByYWNlIHdpdGggaW4tZmxpZ2h0IHJlcXVlc3RzLgogICAgICBpZiAoCiAgICAgICAgYm9keS5hY2NlcHRlZCA9PT0gZmFsc2UgfHwKICAgICAgICBldmVudC50eXBlID09PSAnRVJST1InIHx8CiAgICAgICAgKGV2ZW50LnR5cGUgPT09ICdBTlNXRVJfUkVTVUxUJyAmJiAhWydXUk9OR19BTlNXRVInLCAnQ09SUkVDVF9BTlNXRVInXS5pbmNsdWRlcyhib2R5LmNvZGUpKQogICAgICApIHsKICAgICAgICBjb25zdCBleHBlY3RlZCA9IFsKICAgICAgICAgICdRVUVTVElPTl9OT1RfT1BFTicsCiAgICAgICAgICAnUk9VTkRfTk9UX09QRU4nLAogICAgICAgICAgJ1NUQUxFX1JPVU5EJywKICAgICAgICAgICdST1VORF9NSVNNQVRDSCcsCiAgICAgICAgICAnQ0hBVF9ESVNBQkxFRCcsCiAgICAgICAgICAnR0FNRV9GSU5JU0hFRCcsCiAgICAgICAgICAnUk9VTkRfQ0xPU0VEJywKICAgICAgICBdOwogICAgICAgIGlmIChleHBlY3RlZC5pbmNsdWRlcyhib2R5LmNvZGUpKSByZWplY3RlZC5hZGQoMSwgeyBjb2RlOiBib2R5LmNvZGUgfSk7CiAgICAgICAgZWxzZSBmYWlsKGJvZHkuY29kZSB8fCAnUkVKRUNURUQnKTsKICAgICAgfQogICAgfSBlbHNlIGlmIChldmVudC50eXBlID09PSAnRVJST1InICYmICFyZXF1ZXN0KSB7CiAgICAgIC8vIFRoZSBzZXJ2ZXIgZm9sbG93cyBhIHJlamVjdGVkIEFOU1dFUl9SRVNVTFQgd2l0aCBhbiBFUlJPUiBmb3IgdGhlIHNhbWUgcmVxdWVzdC4KICAgICAgaWYgKCFhbnN3ZXJlZC5oYXMoZXZlbnQucmVxdWVzdElkKSkgZmFpbChib2R5LmNvZGUgfHwgJ1VOU09MSUNJVEVEX0VSUk9SJyk7CiAgICB9CiAgICBpZiAoZXZlbnQudHlwZSA9PT0gJ0NIQVRfTUVTU0FHRScgJiYgdHlwZW9mIGJvZHkubWVzc2FnZSA9PT0gJ3N0cmluZycpIHsKICAgICAgY29uc3QgcGFydHMgPSBib2R5Lm1lc3NhZ2Uuc3BsaXQoJ3wnKTsKICAgICAgaWYgKHBhcnRzWzBdID09PSAnazYnICYmIHBhcnRzWzFdID09PSB0ZXN0LnJ1bikgewogICAgICAgIGNvbnN0IGtleSA9IHBhcnRzLnNsaWNlKDEsIDQpLmpvaW4oJ3wnKTsKICAgICAgICBpZiAoc2Vlbi5oYXMoa2V5KSkgZHVwbGljYXRlcy5hZGQoMSk7CiAgICAgICAgZWxzZSB7CiAgICAgICAgICBzZWVuLmFkZChrZXkpOwogICAgICAgICAgcmVjZWl2ZWQuYWRkKDEpOwogICAgICAgICAgYnJvYWRjYXN0LmFkZChNYXRoLm1heCgwLCBEYXRlLm5vdygpIC0gTnVtYmVyKHBhcnRzWzRdKSkpOwogICAgICAgIH0KICAgICAgfQogICAgfQogICAgLy8gU3RhdGUtYmVhcmluZyBldmVudHMgaGF2ZSB0aGUgc2FtZSB2aWV3IHBheWxvYWQgYXMgU1RBVEVfU05BUFNIT1QuCiAgICBpZiAoYm9keS5waGFzZSAmJiBldmVudC5zdGF0ZVZlcnNpb24gPj0gbGFzdFZlcnNpb24pIHsKICAgICAgbGFzdFZlcnNpb24gPSBldmVudC5zdGF0ZVZlcnNpb247CiAgICAgIHBoYXNlID0gYm9keS5waGFzZTsKICAgICAgcm91bmRJZCA9IGJvZHkucm91bmRJZDsKICAgICAgaWYgKHBoYXNlID09PSAnT1BFTicgJiYgcm91bmRJZCAhPT0gYW5zd2VyUm91bmQpIHsKICAgICAgICBhbnN3ZXJSb3VuZCA9IHJvdW5kSWQ7CiAgICAgICAgYXR0ZW1wdHMgPSAwOwogICAgICAgIG5leHRBbnN3ZXIgPSBEYXRlLm5vdygpOwogICAgICAgIHJvdW5kcy5hZGQoMSk7CiAgICAgIH0KICAgICAgaWYgKGJvZHkuZmluYWxSZXN1bHRzICYmICFmaW5hbFNlZW4pIHsKICAgICAgICBmaW5hbFNlZW4gPSB0cnVlOwogICAgICAgIHJlc3VsdHMuYWRkKDEpOwogICAgICB9CiAgICAgIGlmIChfX1ZVID09PSAxICYmIHBoYXNlICE9PSBsYXN0TG9nZ2VkUGhhc2UpIHsKICAgICAgICBjb25zb2xlLmxvZyhgUGhhc2UgJHtwaGFzZX0sIHJvdW5kICR7cm91bmRJZH0sIGNvbm5lY3RlZCAke2JvZHkuY29ubmVjdGVkUGxheWVyc31gKTsKICAgICAgICBsYXN0TG9nZ2VkUGhhc2UgPSBwaGFzZTsKICAgICAgfQogICAgfQogIH0pOwogIHNvY2tldC5hZGRFdmVudExpc3RlbmVyKCdlcnJvcicsICgpID0+IGZhaWwoJ1dFQlNPQ0tFVF9FUlJPUicpKTsKICBzb2NrZXQuYWRkRXZlbnRMaXN0ZW5lcignY2xvc2UnLCAoKSA9PiBmaW5pc2goY29tcGxldGVkKSk7CiAgdGljayA9IHNldEludGVydmFsKCgpID0+IHsKICAgIGNvbnN0IG5vdyA9IERhdGUubm93KCk7CiAgICBmb3IgKGNvbnN0IFtpZCwgcmVxdWVzdF0gb2YgcGVuZGluZykgewogICAgICBpZiAobm93IC0gcmVxdWVzdC5hdCA+IDUwMDApIHsKICAgICAgICBwZW5kaW5nLmRlbGV0ZShpZCk7CiAgICAgICAgdGltZW91dHMuYWRkKDEsIHsgY29tbWFuZDogcmVxdWVzdC50eXBlIH0pOwogICAgICB9CiAgICB9CiAgICBpZiAoIWFkbWl0dGVkIHx8IHNvY2tldC5yZWFkeVN0YXRlICE9PSAxIHx8IG5vdyA8IGFjdGl2ZUF0IHx8IG5vdyA+PSBzdG9wU2VuZGluZykgcmV0dXJuOwogICAgaWYgKFsnTE9CQlknLCAnUkVBRFknLCAnQ0xPU0VEJ10uaW5jbHVkZXMocGhhc2UpICYmIG5vdyA+PSBuZXh0Q2hhdCkgewogICAgICBtZXNzYWdlKCdDSEFUJyk7CiAgICAgIG5leHRDaGF0ID0gbm93ICsgY2hhdEludGVydmFsOwogICAgfSBlbHNlIGlmIChwaGFzZSA9PT0gJ09QRU4nICYmIGF0dGVtcHRzIDwgMyAmJiBub3cgPj0gbmV4dEFuc3dlcikgewogICAgICBtZXNzYWdlKCdTVUJNSVRfQU5TV0VSJyk7CiAgICAgIGF0dGVtcHRzKys7CiAgICAgIG5leHRBbnN3ZXIgPSBub3cgKyBhbnN3ZXJJbnRlcnZhbDsKICAgIH0KICB9LCAxMDApOwogIGRlYWRsaW5lID0gc2V0VGltZW91dCgKICAgICgpID0+IHsKICAgICAgZmluaXNoKHRydWUpOwogICAgICBzb2NrZXQuY2xvc2UoKTsKICAgIH0sCiAgICBNYXRoLm1heCgxLCBlbmQgLSBEYXRlLm5vdygpKSwKICApOwp9CgpleHBvcnQgZnVuY3Rpb24gaGFuZGxlU3VtbWFyeShkYXRhKSB7CiAgY29uc3QgY291bnQgPSAobmFtZSkgPT4gZGF0YS5tZXRyaWNzW25hbWVdPy52YWx1ZXMuY291bnQgfHwgMDsKICBjb25zdCBleHBlY3RlZCA9IGNvdW50KCdxdWl6X3B1YmxpY19zZW50JykgKiB1c2VyczsKICBjb25zdCBhY3R1YWwgPSBjb3VudCgncXVpel9wdWJsaWNfcmVjZWl2ZWQnKTsKICBjb25zdCB2YWxpZCA9CiAgICBjb3VudCgncXVpel9qb2luZWQnKSA9PT0gdXNlcnMgJiYKICAgIGNvdW50KCdxdWl6X2xhdGVfam9pbnMnKSA9PT0gMCAmJgogICAgY291bnQoJ3F1aXpfdW5leHBlY3RlZF9kaXNjb25uZWN0cycpID09PSAwOwogIGNvbnN0IHRocmVzaG9sZHNQYXNzZWQgPSBPYmplY3QudmFsdWVzKGRhdGEubWV0cmljcykuZXZlcnkoKG1ldHJpYykgPT4KICAgIE9iamVjdC52YWx1ZXMobWV0cmljLnRocmVzaG9sZHMgfHwge30pLmV2ZXJ5KCh0aHJlc2hvbGQpID0+IHRocmVzaG9sZC5vayksCiAgKTsKICBjb25zdCBkZWxpdmVyeVBhc3NlZCA9IHZhbGlkICYmIGV4cGVjdGVkID4gMCAmJiBleHBlY3RlZCA9PT0gYWN0dWFsOwogIGNvbnN0IHJlcG9ydCA9IHsKICAgIHBhc3NlZDogdGhyZXNob2xkc1Bhc3NlZCAmJiBkZWxpdmVyeVBhc3NlZCAmJiBjb3VudCgncXVpel9hbnN3ZXJfcmVzdWx0cycpID4gMCwKICAgIGRlbGl2ZXJ5OiB7CiAgICAgIHZhbGlkQ29ob3J0OiB2YWxpZCwKICAgICAgZXhwZWN0ZWQsCiAgICAgIHJlY2VpdmVkOiBhY3R1YWwsCiAgICAgIGRpZmZlcmVuY2U6IGV4cGVjdGVkIC0gYWN0dWFsLAogICAgICBwYXNzZWQ6IGRlbGl2ZXJ5UGFzc2VkLAogICAgfSwKICAgIGNvdmVyYWdlOiB7CiAgICAgIGFuc3dlclJlc3VsdHM6IGNvdW50KCdxdWl6X2Fuc3dlcl9yZXN1bHRzJyksCiAgICAgIHJvdW5kT2JzZXJ2YXRpb25zOiBjb3VudCgncXVpel9yb3VuZHNfb2JzZXJ2ZWQnKSwKICAgICAgZmluYWxSZXN1bHRPYnNlcnZhdGlvbnM6IGNvdW50KCdxdWl6X2ZpbmFsX3Jlc3VsdHNfb2JzZXJ2ZWQnKSwKICAgIH0sCiAgICBub3RlOiAnRGVsaXZlcnkgdG90YWxzIHJlcXVpcmUgZXZlcnkgVlUgam9pbmVkIGJlZm9yZSB3YXJtdXAgYW5kIHN0YXllZCBjb25uZWN0ZWQuIE5vIHJvdW5kcyBtZWFucyBhbnN3ZXIgaGFuZGxpbmcgd2FzIE5PVCB0ZXN0ZWQuIFRocmVzaG9sZCBleGl0IGNvZGUgZG9lcyBub3QgaW5jbHVkZSB0aGlzIHN1bW1hcnktb25seSBmYW5vdXQgY29tcGFyaXNvbi4nLAogICAgazY6IGRhdGEsCiAgfTsKICBjb25zdCB0cmVuZCA9IChuYW1lKSA9PiB7CiAgICBjb25zdCB2YWx1ZXMgPSBkYXRhLm1ldHJpY3NbbmFtZV0/LnZhbHVlczsKICAgIHJldHVybiB2YWx1ZXMKICAgICAgPyBgcDk1PSR7dmFsdWVzWydwKDk1KSddPy50b0ZpeGVkKDEpfW1zLCBwOTk9JHt2YWx1ZXNbJ3AoOTkpJ10/LnRvRml4ZWQoMSl9bXNgCiAgICAgIDogJ25vIHNhbXBsZXMnOwogIH07CiAgY29uc3QgdGV4dCA9IFsKICAgIGBcblF1aXogbG9hZCB0ZXN0OiAke3JlcG9ydC5wYXNzZWQgPyAnUEFTUycgOiAnRkFJTCAvIElOQ09NUExFVEUnfWAsCiAgICBgSm9pbmVkICR7Y291bnQoJ3F1aXpfam9pbmVkJyl9LyR7dXNlcnN9OyBlcnJvcnMgJHtjb3VudCgncXVpel9lcnJvcnMnKX07IHRpbWVvdXRzICR7Y291bnQoJ3F1aXpfcmVxdWVzdF90aW1lb3V0cycpfTsgdW5leHBlY3RlZCBkaXNjb25uZWN0cyAke2NvdW50KCdxdWl6X3VuZXhwZWN0ZWRfZGlzY29ubmVjdHMnKX1gLAogICAgYFJlcXVlc3QgJHt0cmVuZCgncXVpel9yZXF1ZXN0X21zJyl9YCwKICAgIGBCcm9hZGNhc3QgJHt0cmVuZCgncXVpel9icm9hZGNhc3RfbXMnKX1gLAogICAgYERlbGl2ZXJ5ICR7YWN0dWFsfS8ke2V4cGVjdGVkfTsgZHVwbGljYXRlICR7Y291bnQoJ3F1aXpfZHVwbGljYXRlX21lc3NhZ2VzJyl9OyBjb2hvcnQgdmFsaWQ9JHt2YWxpZH1gLAogICAgYEFuc3dlciByZXN1bHRzICR7cmVwb3J0LmNvdmVyYWdlLmFuc3dlclJlc3VsdHN9OyBmaW5hbCByZXN1bHQgb2JzZXJ2YXRpb25zICR7cmVwb3J0LmNvdmVyYWdlLmZpbmFsUmVzdWx0T2JzZXJ2YXRpb25zfWAsCiAgICByZXBvcnQuY292ZXJhZ2UuYW5zd2VyUmVzdWx0cwogICAgICA/ICcnCiAgICAgIDogJ1dBUk5JTkc6IE5vIGFuc3dlciByZXN1bHRzLiBPcGVuIGEgcXVlc3Rpb24gbWFudWFsbHkgZHVyaW5nIHRoZSBuZXh0IHJ1bi4nLAogICAgJ1NlZSBzdW1tYXJ5Lmpzb24gZm9yIHRocmVzaG9sZCByZXN1bHRzIGFuZCBjb3ZlcmFnZS5cbicsCiAgXQogICAgLmZpbHRlcihCb29sZWFuKQogICAgLmpvaW4oJ1xuJyk7CiAgcmV0dXJuIHsgc3Rkb3V0OiB0ZXh0LCBbX19FTlYuU1VNTUFSWV9QQVRIIHx8ICdzdW1tYXJ5Lmpzb24nXTogSlNPTi5zdHJpbmdpZnkocmVwb3J0LCBudWxsLCAyKSB9Owp9Cg==';

const folder = dirname(fileURLToPath(import.meta.url));
const [url, k6 = 'k6', usersText = '60', secondsText = '120'] = process.argv.slice(2);
async function askPassword() {
  if (!process.stdin.isTTY) throw new Error('Set HOST_PASSWORD when running without a terminal.');
  process.stdout.write('Server host password: ');
  return new Promise((done) => {
    let value = '';
    process.stdin.setRawMode(true);
    process.stdin.resume();
    const onData = (chunk) => {
      for (const char of chunk.toString()) {
        if (char === '\r' || char === '\n') {
          process.stdin.off('data', onData);
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdout.write('\n');
          done(value);
          return;
        }
        if (char === '\u0003') process.exit(130);
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else value += char;
      }
    };
    process.stdin.on('data', onData);
  });
}
const users = Number(usersText);
const seconds = Number(secondsText);
if (!url || !/^wss?:\/\/[^/]+\/ws$/.test(url))
  throw new Error('Usage: node run-lan.mjs ws://SERVER_IP:3000/ws [k6.exe] [users] [seconds]');
if (!Number.isInteger(users) || users < 1 || !Number.isInteger(seconds) || seconds < 30)
  throw new Error('Users must be >= 1 and seconds must be >= 30.');
const password = process.env.HOST_PASSWORD || await askPassword();
if (!password) throw new Error('A server host password is required.');
const report = resolve(process.env.QUIZ_REPORT_ROOT || folder, 'reports', new Date().toISOString().replace(/[:.]/g, '-'));
await mkdir(report, { recursive: true });
const log = createWriteStream(join(report, 'run.log'), { flags: 'a' });
const record = (line) => {
  const entry = `[${new Date().toISOString()}] ${line}`;
  console.log(entry);
  log.write(entry + '\n');
};
const save = async (name, data) => writeFile(join(report, name), JSON.stringify(data, null, 2));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
let socket, load;
const pending = new Map();
let sequence = 0;
let roundId = 0;
let exitCode = 1;
try {
  record(`Target ${url}; users ${users}; duration ${seconds}s; report ${report}`);
  socket = new WebSocket(url);
  socket.addEventListener('message', ({ data }) => {
    const event = JSON.parse(data);
    if (event.payload?.roundId) roundId = event.payload.roundId;
    const request = pending.get(event.requestId);
    if (request) {
      pending.delete(event.requestId);
      clearTimeout(request.timer);
      event.type === 'ERROR' ? request.reject(new Error(JSON.stringify(event.payload))) : request.resolve(event);
    }
  });
  await new Promise((done, fail) => {
    socket.addEventListener('open', done, { once: true });
    socket.addEventListener('error', () => fail(new Error(`Cannot reach ${url}`)), { once: true });
  });
  const command = (type, payload = {}) => new Promise((done, fail) => {
    const requestId = `lan-host-${++sequence}`;
    const timer = setTimeout(() => {
      pending.delete(requestId);
      fail(new Error(`Host command timed out: ${type}`));
    }, 10000);
    pending.set(requestId, { resolve: done, reject: fail, timer });
    socket.send(JSON.stringify({ type, requestId, roundId, payload }));
  });
  await command('HOST_AUTH', { password });
  record('Host authenticated');
  const catalogUrl = url.replace(/^ws/, 'http').replace(/\/ws$/, '/api/player/catalog');
  const catalogResponse = await fetch(catalogUrl);
  if (!catalogResponse.ok) throw new Error(`Cannot load question catalog: HTTP ${catalogResponse.status}`);
  const catalog = await catalogResponse.json();
  if (!catalog.questions?.length) throw new Error('No questions available');
  const scenario = join(report, 'quiz.k6.js');
  await writeFile(scenario, Buffer.from(K6_SCRIPT_BASE64, 'base64'));
  const args = [
    'run', '--no-usage-report', '-e', `SERVER_URL=${url}`, '-e', `USERS=${users}`,
    '-e', `SECONDS=${seconds}`, '-e', 'WARMUP_SECONDS=10', '-e', 'DRAIN_SECONDS=10',
    '-e', `SUMMARY_PATH=${join(report, 'summary.json')}`, scenario,
  ];
  const { HOST_PASSWORD: _hostPassword, ...loadEnvironment } = process.env;
  load = spawn(k6, args, { env: { ...loadEnvironment, K6_WEB_DASHBOARD: 'false' }, stdio: ['ignore', 'pipe', 'pipe'] });
  const output = createWriteStream(join(report, 'k6.log'));
  for (const stream of [load.stdout, load.stderr]) stream.on('data', (chunk) => {
    output.write(chunk);
    process.stdout.write(chunk);
  });
  const finished = new Promise((done, fail) => {
    load.once('exit', done);
    load.once('error', fail);
  });
  await wait(13000);
  record(`Opening question ${catalog.questions[0].id}`);
  await command('SELECT_QUESTION', { questionId: catalog.questions[0].id });
  await command('START_QUESTION');
  await wait(7000);
  await command('END_ROUND');
  record('Round closed');
  await wait(3000);
  await command('CONFIRM_RESULTS');
  record('Final results confirmed');
  const k6Exit = await finished;
  const summary = JSON.parse(await readFile(join(report, 'summary.json'), 'utf8'));
  const checks = {
    joined: summary.k6.metrics.quiz_joined.values.count === users,
    answers: summary.coverage.answerResults === users * 3,
    delivery: summary.delivery.passed,
    finalResults: summary.coverage.finalResultObservations === users,
    errors: ['quiz_errors', 'quiz_request_timeouts', 'quiz_unexpected_disconnects', 'quiz_duplicate_messages']
      .every((name) => summary.k6.metrics[name].values.count === 0),
    performance: summary.passed,
  };
  await save('lan-result.json', { target: url, users, seconds, k6Exit, checks,
    requestP95Ms: summary.k6.metrics.quiz_request_ms.values['p(95)'],
    broadcastP95Ms: summary.k6.metrics.quiz_broadcast_ms.values['p(95)'] });
  record(`Checks: ${JSON.stringify(checks)}`);
  exitCode = Object.values(checks).every(Boolean) && k6Exit === 0 ? 0 : 1;
} catch (error) {
  record(`FAILED: ${error.stack || error}`);
} finally {
  for (const request of pending.values()) clearTimeout(request.timer);
  socket?.close();
  if (load && load.exitCode === null) load.kill();
  record(`Report: ${report}`);
  log.end();
}
process.exitCode = exitCode;
