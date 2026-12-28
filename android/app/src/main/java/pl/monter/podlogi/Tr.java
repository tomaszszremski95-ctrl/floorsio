package pl.monter.podlogi;

import java.util.HashMap;
import java.util.Map;

/** Tłumaczenia krótkich komunikatów systemowych (toasty) – język wybiera aplikacja (setLanguage z JS). */
final class Tr {
    static volatile String lang = "pl";
    private static final Map<String, String[]> M = new HashMap<>();

    private static void p(String pl, String uk, String en, String de) { M.put(pl, new String[] { uk, en, de }); }

    static {
        p("Brak aplikacji do otwarcia: ", "Немає програми, щоб відкрити: ", "No app to open: ", "Keine App zum Öffnen: ");
        p("Zdjęcie: aparat lub galeria", "Фото: камера або галерея", "Photo: camera or gallery", "Foto: Kamera oder Galerie");
        p("Wybierz plik", "Виберіть файл", "Choose a file", "Datei wählen");
        p("Pobrany plik nie jest nowszą wersją Floorsio", "Завантажений файл не є новішою версією Floorsio", "The downloaded file is not a newer version of Floorsio", "Die geladene Datei ist keine neuere Version von Floorsio");
        p("Zezwól tej aplikacji na instalowanie aktualizacji, potem wróć przyciskiem Wstecz", "Дозвольте цій програмі встановлювати оновлення, потім поверніться кнопкою «Назад»", "Allow this app to install updates, then come back with the Back button", "Erlaube dieser App, Updates zu installieren, und kehre dann mit der Zurück-Taste zurück");
        p("Nie udało się pobrać aktualizacji – sprawdź internet i spróbuj ponownie", "Не вдалося завантажити оновлення – перевірте інтернет і спробуйте ще раз", "Could not download the update – check your internet connection and try again", "Update konnte nicht geladen werden – prüfe die Internetverbindung und versuche es erneut");
        p("Brak instalatora pakietów w telefonie", "У телефоні немає інсталятора пакетів", "No package installer on this phone", "Kein Paketinstaller auf diesem Handy");
        p("Nie udało się udostępnić pliku", "Не вдалося поділитися файлом", "Could not share the file", "Datei konnte nicht geteilt werden");
        p("Aktualizacja już się pobiera…", "Оновлення вже завантажується…", "The update is already downloading…", "Das Update wird bereits geladen…");
        p("Brak rozpoznawania mowy w telefonie (zainstaluj aplikację Google)", "У телефоні немає розпізнавання мовлення (встановіть застосунок Google)", "No speech recognition on this phone (install the Google app)", "Keine Spracherkennung auf diesem Handy (installiere die Google-App)");
        p("Brak aplikacji kalendarza", "Немає програми календаря", "No calendar app", "Keine Kalender-App");
        p("Pobieram aktualizację…", "Завантажую оновлення…", "Downloading the update…", "Update wird geladen…");
        p("Nowa wersja Floorsio jest gotowa", "Нова версія Floorsio готова", "A new version of Floorsio is ready", "Eine neue Version von Floorsio ist bereit");
        p("Aktualizacja została pobrana. Uruchom aplikację ponownie, żeby ją zainstalować – Twoje dane zostają.", "Оновлення завантажено. Перезапустіть застосунок, щоб установити його – ваші дані збережуться.", "The update has been downloaded. Restart the app to install it – your data stays.", "Das Update wurde geladen. Starte die App neu, um es zu installieren – deine Daten bleiben erhalten.");
        p("Uruchom ponownie", "Перезапустити", "Restart", "Neu starten");
        p("Później", "Пізніше", "Later", "Später");
        p("Sklep Play nie zgłasza nowej wersji – otwieram stronę Floorsio w sklepie", "Play Маркет не показує нової версії – відкриваю сторінку Floorsio в магазині", "Google Play reports no new version – opening the Floorsio page in the store", "Google Play meldet keine neue Version – die Floorsio-Seite wird geöffnet");
        p("Nie udało się sprawdzić aktualizacji – otwieram stronę Floorsio w Sklepie Play", "Не вдалося перевірити оновлення – відкриваю сторінку Floorsio в Play Маркеті", "Could not check for updates – opening the Floorsio page in Google Play", "Updates konnten nicht geprüft werden – die Floorsio-Seite in Google Play wird geöffnet");
    }

    static String t(String pl) {
        if ("pl".equals(lang)) return pl;
        String[] v = M.get(pl);
        if (v == null) return pl;
        return "uk".equals(lang) ? v[0] : "de".equals(lang) ? v[2] : v[1];
    }

    private Tr() { }
}
