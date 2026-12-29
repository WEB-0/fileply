using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;

namespace Fileply
{
    sealed partial class Cleanup
    {
        internal enum Area { All, Windows, Browser, Work, Developer, Media, Downloads }

        internal sealed class Scope
        {
            readonly Area area;
            readonly string app, label;
            readonly HashSet<string> drives;
            internal Scope(Area area, string label, string app = null)
            {
                this.area = area; this.label = label; this.app = app;
            }
            internal bool Includes(Area kind, string name)
            {
                return (area == Area.All || kind == area) && (app == null || app == name);
            }
            // Drive selections only narrow OS-known application roots. No root is used as a scan path.
            Scope(IEnumerable<string> selected)
            {
                drives = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var root in selected)
                {
                    if (root == null || root.Length != 3 || root[1] != ':' || root[2] != '\\' ||
                        Char.ToUpperInvariant(root[0]) < 'A' || Char.ToUpperInvariant(root[0]) > 'Z') throw new ArgumentException();
                    drives.Add(root.ToUpperInvariant());
                }
                if (drives.Count == 0) throw new ArgumentException();
                label = "PC  ·  " + String.Join("  ", drives.OrderBy(d => d));
            }
            internal static Scope ForDrives(string[] selected)
            {
                if (selected == null || selected.Length > 26) throw new ArgumentException();
                return new Scope(selected);
            }
            internal bool SameDrives(string[] selected)
            {
                return drives != null && selected != null && drives.SetEquals(selected);
            }
            internal IEnumerable<Scope> IndividualDrives()
            {
                if (drives == null || drives.Count <= 1) return null;
                return drives.Select(d => ForDrives(new[] { d }));
            }
            internal bool Covers(string directory)
            {
                return drives == null || (directory != null && directory.Length >= 3 && drives.Contains(directory.Substring(0, 3)));
            }
            public override string ToString() { return label; }
        }

        internal IEnumerable<Scope> Scopes()
        {
            yield return new Scope(Area.All, "내 계정 전체");
            yield return new Scope(Area.Windows, "Windows · 사용자 캐시");
            yield return new Scope(Area.Browser, "웹 브라우저");
            yield return new Scope(Area.Work, "업무 · 소통 앱");
            yield return new Scope(Area.Developer, "개발 도구");
            yield return new Scope(Area.Media, "미디어 · 디자인");
            yield return new Scope(Area.Downloads, "미완료 다운로드 · 수동 선택");
            var apps = rules.Where(r => r.App != "Windows" && r.Kind != Area.Downloads).Select(r => r.App).Concat(Families.Select(p => p.App));
            foreach (var app in apps.Distinct().OrderBy(name => name))
                yield return new Scope(Area.All, "앱  ·  " + app, app);
        }

        static bool ShaderEntry(string name)
        {
            return Extension(name, ".bin") || Extension(name, ".cache");
        }
        static bool AmdShader(string name)
        {
            return ShaderEntry(name) || (Extension(name, ".par") && name.Length >= 20 && Hex(name.Substring(0, name.Length - 4)));
        }
        static bool CrashDump(string name)
        {
            return Extension(name, ".dmp") || Extension(name, ".mdmp") || Extension(name, ".hdmp");
        }
        static bool ExplorerEntry(string name)
        {
            // Individual generated image caches. Never include indexes or settings.
            string[] parts = name.ToLowerInvariant().Split(new[] { '_' }, 2);
            if (parts.Length != 2 || (parts[0] != "thumbcache" && parts[0] != "iconcache")) return false;
            switch (parts[1])
            {
                case "16.db": case "32.db": case "48.db": case "96.db": case "256.db":
                case "768.db": case "1280.db": case "1920.db": case "2560.db": case "exif.db":
                case "wide.db": case "wide_alternate.db": case "wide_large.db": return true;
                default: return false;
            }
        }

        // Only directly contained disposable cache entries are eligible. Shared
        // databases, profile state, extension storage and offline content stay out.
        static Rule[] BuiltIn()
        {
            var catalog = new List<Rule> {
                new Rule("임시 파일", "Temp", n => Extension(n, ".tmp")),
                new Rule("오류 덤프", "CrashDumps", CrashDump, 30),
                new Rule("오류 보고 임시 파일", @"Microsoft\Windows\WER\Temp", n => Extension(n, ".tmp") || CrashDump(n), 30),
                new Rule("진단 추적 파일", @"Temp\Diagnostics", n => Extension(n, ".etl"), 30),
                new Rule("탐색기 미리 보기·아이콘", @"Microsoft\Windows\Explorer", ExplorerEntry, 30),
                new Rule("DirectX 셰이더", "D3DSCache", ShaderEntry),
                new Rule("셰이더 캐시", @"Intel\ShaderCache", ShaderEntry, app: "Intel"),
                new Rule("셰이더 캐시", @"NVIDIA Corporation\NV_Cache", ShaderEntry, app: "NVIDIA"),
                new Rule("DirectX 셰이더", @"NVIDIA\DXCache", ShaderEntry, app: "NVIDIA"),
                new Rule("OpenGL 셰이더", @"NVIDIA\GLCache", ShaderEntry, app: "NVIDIA"),
                new Rule("30일 이상 · 보관 및 복원 전용", "Downloads", IsPartialDownload, 30,
                    app: "미완료 다운로드", kind: Area.Downloads)
            };
            foreach (var cache in new[] { "DxCache", "DxcCache", "GLCache", "VkCache" })
                catalog.Add(new Rule(cache + " 셰이더", @"AMD\" + cache, AmdShader, app: "AMD"));

            AddCaches(catalog, "Opera", @"Opera Software\Opera Stable", "opera", Area.Browser, false);
            AddCaches(catalog, "Opera GX", @"Opera Software\Opera GX Stable", "opera", Area.Browser, false);
            AddCaches(catalog, "Opera Beta", @"Opera Software\Opera Next", "opera", Area.Browser, false);
            AddCaches(catalog, "Opera Developer", @"Opera Software\Opera Developer", "opera", Area.Browser, false);
            AddCaches(catalog, "Opera", @"Opera Software\Opera Stable\Default", "opera", Area.Browser, false, "Default · ");
            AddCaches(catalog, "Opera GX", @"Opera Software\Opera GX Stable\Default", "opera", Area.Browser, false, "Default · ");
            AddCaches(catalog, "Teams", @"Packages\MSTeams_8wekyb3d8bbwe\LocalCache\Microsoft\MSTeams\EBWebView\Default", "ms-teams", Area.Work, false);
            AddCaches(catalog, "Teams Classic", @"Microsoft\Teams", "Teams", Area.Work);
            AddCaches(catalog, "Slack", "Slack", "slack", Area.Work);
            AddCaches(catalog, "Discord", "discord", "Discord", Area.Work);
            AddCaches(catalog, "Discord PTB", "discordptb", "DiscordPTB", Area.Work);
            AddCaches(catalog, "Discord Canary", "discordcanary", "DiscordCanary", Area.Work);
            AddCaches(catalog, "Notion", "Notion", "Notion", Area.Work);
            AddCaches(catalog, "Obsidian", "obsidian", "Obsidian", Area.Work);
            AddCaches(catalog, "Logseq", "Logseq", "Logseq", Area.Work);
            AddCaches(catalog, "Figma", "Figma", "Figma", Area.Work);
            AddCaches(catalog, "Trello", "Trello", "Trello", Area.Work);
            AddCaches(catalog, "Asana", "Asana", "Asana", Area.Work);
            AddCaches(catalog, "Typora", "Typora", "Typora", Area.Work);
            AddCaches(catalog, "Signal", "Signal", "Signal", Area.Work);
            AddCaches(catalog, "Element", "Element", "Element", Area.Work);
            AddCaches(catalog, "Mattermost", "Mattermost", "Mattermost", Area.Work);
            AddCaches(catalog, "Rocket.Chat", "Rocket.Chat", "Rocket.Chat", Area.Work);
            AddCaches(catalog, "Zulip", "Zulip", "Zulip", Area.Work);
            AddCaches(catalog, "Joplin", "Joplin", "Joplin", Area.Work);
            AddCaches(catalog, "Simplenote", "Simplenote", "Simplenote", Area.Work);
            AddCaches(catalog, "Miro", "Miro", "Miro", Area.Work);
            AddCaches(catalog, "draw.io", "draw.io", "draw.io", Area.Work);
            AddCaches(catalog, "Franz", "Franz", "Franz", Area.Work);
            AddCaches(catalog, "Ferdium", "Ferdium", "Ferdium", Area.Work);
            AddCaches(catalog, "Rambox", "rambox", "Rambox", Area.Work);
            AddCaches(catalog, "VS Code", "Code", "Code", Area.Developer);
            AddCaches(catalog, "VS Code Insiders", "Code - Insiders", "Code - Insiders", Area.Developer);
            AddCaches(catalog, "VSCodium", "VSCodium", "VSCodium", Area.Developer);
            AddCaches(catalog, "Cursor", "Cursor", "Cursor", Area.Developer);
            AddCaches(catalog, "Windsurf", "Windsurf", "Windsurf", Area.Developer);
            AddCaches(catalog, "Postman", "Postman", "Postman", Area.Developer);
            AddCaches(catalog, "Insomnia", "Insomnia", "Insomnia", Area.Developer);
            AddCaches(catalog, "GitHub Desktop", "GitHub Desktop", "GitHubDesktop", Area.Developer);
            AddCaches(catalog, "Azure Data Studio", "azuredatastudio", "azuredatastudio", Area.Developer);
            AddCaches(catalog, "Docker Desktop", "Docker Desktop", "Docker Desktop", Area.Developer);
            AddCaches(catalog, "GitKraken", "GitKraken", "gitkraken", Area.Developer);
            AddCaches(catalog, "Bruno", "bruno", "bruno", Area.Developer);
            AddCaches(catalog, "Beekeeper Studio", "beekeeper-studio", "Beekeeper Studio", Area.Developer);
            AddCaches(catalog, "Arduino IDE", "arduino-ide", "Arduino IDE", Area.Developer);
            AddCaches(catalog, "MongoDB Compass", "MongoDB Compass", "MongoDBCompass", Area.Developer);
            AddCaches(catalog, "Tabby", "tabby", "Tabby", Area.Developer);
            AddCaches(catalog, "Hyper", "Hyper", "Hyper", Area.Developer);
            AddCaches(catalog, "Unity Hub", "UnityHub", "Unity Hub", Area.Developer);
            AddCaches(catalog, "LM Studio", "LM Studio", "LM Studio", Area.Developer);
            AddCaches(catalog, "Spotify", @"Spotify\Browser", "Spotify", Area.Media, false);
            AddCaches(catalog, "TIDAL", "TIDAL", "TIDAL", Area.Media);
            AddCaches(catalog, "Deezer", "Deezer", "Deezer", Area.Media);
            AddCaches(catalog, "Streamlabs Desktop", "slobs-client", "Streamlabs Desktop", Area.Media);
            AddCaches(catalog, "OBS Studio", @"obs-studio\plugin_config\obs-browser", "obs64", Area.Media);
            return catalog.ToArray();
        }

        static void AddCaches(List<Rule> catalog, string app, string folder, string process, Area area,
                              bool roaming = true, string profile = "")
        {
            foreach (var pair in new[] {
                new[] { @"Cache\Cache_Data", "웹 캐시" },
                new[] { @"Code Cache\js", "JavaScript 캐시" },
                new[] { @"Code Cache\wasm", "WebAssembly 캐시" },
                new[] { "GPUCache", "GPU 캐시" },
                new[] { "DawnGraphiteCache", "Graphite 셰이더 캐시" },
                new[] { "DawnWebGPUCache", "WebGPU 셰이더 캐시" }
            })
                catalog.Add(new Rule(profile + pair[1], folder + @"\" + pair[0], BrowserEntry, 7, process, app, area, roaming));
        }

        sealed class Family
        {
            internal readonly string App, Folder, Process;
            internal readonly bool Gecko;
            internal readonly Area Kind;
            internal Family(string app, string folder, string process, bool gecko = false, Area kind = Area.Browser)
            {
                App = app; Folder = folder; Process = process; Gecko = gecko; Kind = kind;
            }
        }
        static readonly Family[] Families = {
            new Family("Chrome", @"Google\Chrome\User Data", "chrome"),
            new Family("Chrome Beta", @"Google\Chrome Beta\User Data", "chrome"),
            new Family("Chrome Canary", @"Google\Chrome SxS\User Data", "chrome"),
            new Family("Chrome Dev", @"Google\Chrome Dev\User Data", "chrome"),
            new Family("Edge", @"Microsoft\Edge\User Data", "msedge"),
            new Family("Edge Beta", @"Microsoft\Edge Beta\User Data", "msedge"),
            new Family("Edge Dev", @"Microsoft\Edge Dev\User Data", "msedge"),
            new Family("Edge Canary", @"Microsoft\Edge SxS\User Data", "msedge"),
            new Family("Brave", @"BraveSoftware\Brave-Browser\User Data", "brave"),
            new Family("Brave Beta", @"BraveSoftware\Brave-Browser-Beta\User Data", "brave"),
            new Family("Brave Nightly", @"BraveSoftware\Brave-Browser-Nightly\User Data", "brave"),
            new Family("Yandex Browser", @"Yandex\YandexBrowser\User Data", "browser"),
            new Family("Avast Secure Browser", @"AVAST Software\Browser\User Data", "AvastBrowser"),
            new Family("AVG Secure Browser", @"AVG\Browser\User Data", "AVGBrowser"),
            new Family("Slimjet", @"Slimjet\User Data", "slimjet"),
            new Family("Comodo Dragon", @"Comodo\Dragon\User Data", "dragon"),
            new Family("Vivaldi", @"Vivaldi\User Data", "vivaldi"),
            new Family("Chromium", @"Chromium\User Data", "chrome"),
            new Family("네이버 웨일", @"Naver\Naver Whale\User Data", "whale"),
            new Family("Firefox", @"Mozilla\Firefox\Profiles", "firefox", true),
            new Family("Waterfox", @"Waterfox\Profiles", "waterfox", true),
            new Family("LibreWolf", @"LibreWolf\Profiles", "librewolf", true),
            new Family("Floorp", @"Floorp\Profiles", "floorp", true),
            new Family("Zen", @"zen\Profiles", "zen", true),
            new Family("Thunderbird", @"Thunderbird\Profiles", "thunderbird", true, Area.Work)
        };

        static bool ProfileName(string name, bool gecko)
        {
            if (!gecko)
            {
                if (name == "Default" || name == "Guest Profile") return true;
                return name.Length >= 9 && name.Length <= 12 && name.StartsWith("Profile ", StringComparison.Ordinal) &&
                    name[8] != '0' && name.Skip(8).All(ch => ch >= '0' && ch <= '9');
            }
            if (name.Length < 10 || name.Length > 72 || name[8] != '.') return false;
            for (int i = 0; i < name.Length; ++i)
            {
                if (i == 8) continue;
                char ch = name[i];
                if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') ||
                    (i > 8 && (ch == '-' || ch == '_'))) continue;
                return false;
            }
            return true;
        }

        static List<Rule> ForProfile(Family family, string name)
        {
            var found = new List<Rule>();
            if (!ProfileName(name, family.Gecko)) return found;
            string folder = family.Folder + @"\" + name;
            if (family.Gecko)
                found.Add(new Rule(name + " · 웹 캐시", folder + @"\cache2\entries", n => n.Length == 40 && Hex(n),
                    7, family.Process, family.App, family.Kind));
            else AddCaches(found, family.App, folder, family.Process, family.Kind, false, name + " · ");
            return found;
        }

        // Only generated browser or desktop cache files qualify for a shortcut.
        // Temp, dumps, user downloads, system caches and held files require
        // individual review. The selected app must be explicit, even if only one
        // group happens to be visible after a disk scan.
        internal static bool BatchCache(Item item, string app)
        {
            if (item == null || item.Held || String.IsNullOrEmpty(app)) return false;
            var group = item.Group;
            if (group == null || group.App != app || String.IsNullOrEmpty(group.ProcessName) ||
                (group.Kind != Area.Browser && group.Kind != Area.Work &&
                 group.Kind != Area.Media && group.Kind != Area.Developer)) return false;
            string name = Path.GetFileName(item.Original);
            return group.Matches(name) && (BrowserEntry(name) ||
                (group.Folder.EndsWith(@"\cache2\entries", StringComparison.OrdinalIgnoreCase) &&
                name.Length == 40 && Hex(name)));
        }

        bool Registered(Rule rule)
        {
            Rule known;
            return Array.IndexOf(rules, rule) >= 0 || (profiles.TryGetValue(rule.Folder, out known) && known == rule);
        }

        FolderLease HomeLease(bool fromRoaming)
        {
            string home = fromRoaming ? roaming : local;
            if (!LocalFolder(home)) throw new IOException();
            var lease = new FolderLease(home, false, true);
            try
            {
                // Redirected application data must still be private to this account.
                if (profile != null && !home.StartsWith(profile + @"\", StringComparison.OrdinalIgnoreCase) &&
                    !OwnedByCurrentUser(lease.Leaf, true)) throw new UnauthorizedAccessException();
                return lease;
            }
            catch { lease.Dispose(); throw; }
        }
        bool Available(bool fromRoaming, Scope scope, Result result)
        {
            string home = fromRoaming ? roaming : local;
            if (scope != null && !scope.Covers(home)) return false;
            try
            {
                using (HomeLease(fromRoaming)) return true;
            }
            catch (Exception e) when (Inaccessible(e))
            {
                result.Warnings.Add(fromRoaming ? "로밍 폴더 제외" : "로컬 앱 폴더 제외");
                return false;
            }
        }

        IEnumerable<Rule> Candidates(bool held, Scope scope, Result result, CancellationToken token)
        {
            token.ThrowIfCancellationRequested();
            bool localReady = Available(false, scope, result);
            bool roamingReady = rules.Any(r => r.Roaming && (scope == null || scope.Includes(r.Kind, r.App))) &&
                Available(true, scope, result);
            foreach (var rule in rules)
            {
                token.ThrowIfCancellationRequested();
                if (scope != null && !scope.Includes(rule.Kind, rule.App)) continue;
                if (!(rule.Roaming ? roamingReady : localReady)) continue;
                // Recovery must stay visible if the browser is running or the
                // registered download folder has moved. Transfer revalidates it.
                if (rule.Kind == Area.Downloads && (held ? !SameDrive(profile, local) : !DownloadsAvailable()))
                {
                    result.Warnings.Add("다운로드 제외 · 브라우저 실행 또는 보호 조건 불충족");
                    continue;
                }
                yield return rule;
            }
            if (!profileDiscovery || !localReady) yield break;
            foreach (var family in Families)
            {
                token.ThrowIfCancellationRequested();
                if (scope != null && !scope.Includes(family.Kind, family.App)) continue;
                string root = Path.Combine(held ? Path.Combine(local, Holding) : local, family.Folder);
                var detected = new List<Rule>();
                try
                {
                    int inspected = 0, accepted = 0;
                    using (var guard = new FolderLease(root, false, true))
                    foreach (string path in Directory.EnumerateDirectories(root))
                    {
                        token.ThrowIfCancellationRequested();
                        if (++inspected > 512) { result.Limited = true; break; }
                        var candidates = ForProfile(family, Path.GetFileName(path));
                        if (candidates.Count == 0) continue;
                        if (++accepted > 32) { result.Limited = true; break; }
                        foreach (var candidate in candidates)
                        {
                            Rule known;
                            if (!profiles.TryGetValue(candidate.Folder, out known))
                            {
                                if (profiles.Count >= 4096) { result.Limited = true; break; }
                                known = candidate;
                                profiles.Add(known.Folder, known);
                            }
                            detected.Add(known);
                        }
                    }
                }
                catch (DirectoryNotFoundException) { }
                catch (Exception e) when (Inaccessible(e)) { result.Warnings.Add(family.App + " 프로필 접근 불가"); }
                foreach (var rule in detected) yield return rule;
            }
        }

        static bool CheckCatalog()
        {
            var rules = BuiltIn();
            var supported = rules.Where(r => r.Kind != Area.Windows && r.Kind != Area.Downloads).Select(r => r.App)
                .Concat(Families.Select(f => f.App)).Distinct(StringComparer.OrdinalIgnoreCase).Count();
            if (supported < 78) return false;
            var cache = rules.First(r => r.Kind == Area.Work);
            var tmp = rules.First(r => r.Kind == Area.Windows);
            Func<Rule, bool, Item> candidate = (rule, held) =>
                new Item(rule, "f_abcdef", "f_abcdef", held, new Stamp(), new Stamp(), 0);
            if (!BatchCache(candidate(cache, false), cache.App) || BatchCache(candidate(cache, true), cache.App) ||
                BatchCache(candidate(cache, false), null) || BatchCache(candidate(cache, false), "Different") ||
                BatchCache(candidate(tmp, false), tmp.App)) return false;
            if (rules.Select(r => r.Folder).Distinct(StringComparer.OrdinalIgnoreCase).Count() != rules.Length) return false;
            foreach (var folder in rules.Select(r => r.Folder).Concat(Families.Select(f => f.Folder)))
            {
                if (folder.Length == 0 || folder.Contains(":") || folder.Contains("/") ||
                    folder.Split('\\').Any(name => name.Length == 0 || name.StartsWith(".") || name.EndsWith(" "))) return false;
            }
            if (!ExplorerEntry("thumbcache_256.db") || !ExplorerEntry("thumbcache_wide_large.db") ||
                ExplorerEntry("thumbcache_idx.db") || ExplorerEntry("Settings.db")) return false;
            if (!CrashDump("app.mdmp") || CrashDump("notes.txt") || !AmdShader("0123456789abcdef.par") ||
                AmdShader("document.par") || AmdShader("1234567890abcdef.par.exe")) return false;
            foreach (var name in new[] { "Guest Profile", "Default", "Profile 1", "Profile 1234" })
                if (ForProfile(Families[0], name).Count != 6) return false;
            foreach (var bad in new[] { "System Profile", "Profile 0", @"Profile 1\Cookies", "Profile ..", "Default ", "Profile 1:ads" })
                if (ProfileName(bad, false)) return false;
            var firefox = Families.Single(f => f.App == "Firefox");
            var entry = ForProfile(firefox, "ab12cdef.default-release").Single();
            if (!entry.Matches(new string('A', 40)) || entry.Matches(new string('x', 40)) ||
                ProfileName("abcd1234../places.sqlite", true) || ProfileName("abcd1234.abc:def", true)) return false;
            var developer = new Scope(Area.Developer, "");
            var code = new Scope(Area.All, "", "VS Code");
            if (!developer.Includes(Area.Developer, "Cursor") || developer.Includes(Area.Work, "Slack") ||
                !code.Includes(Area.Developer, "VS Code") || code.Includes(Area.Developer, "VS Code Insiders")) return false;
            foreach (var rule in rules.Where(r => r.Kind != Area.Windows && r.Kind != Area.Downloads))
            {
                if (String.IsNullOrEmpty(rule.ProcessName) || !rule.Matches("f_12ABff") ||
                    rule.Matches("data_0") || rule.Matches("index") || rule.Matches("Cookies") ||
                    rule.Matches("History") || rule.Matches("Preferences") || rule.Matches("document.pdf")) return false;
            }
            var drive = Scope.ForDrives(new[] { @"D:\" });
            if (!drive.Covers(@"d:\Mine\AppData\Roaming") || drive.Covers(@"C:\Users\me\AppData\Local") ||
                drive.Covers(@"\\share\folder") || drive.SameDrives(new[] { @"C:\" })) return false;
            foreach (var bad in new[] { "", "D:", @"D:\Temp", @"\\host\folder", @"1:\" })
            {
                try { Scope.ForDrives(new[] { bad }); return false; }
                catch (ArgumentException) { }
            }
            if (!SafeAppLocation(@"D:\Mine\AppData\Roaming", "Roaming") ||
                !SafeAppLocation(@"D:\Users\Me\AppData\Roaming", "Roaming", @"C:\Users\Me") ||
                SafeAppLocation(@"D:\Users\Other\AppData\Roaming", "Roaming", @"C:\Users\Me") ||
                SafeAppLocation(@"D:\Users\Public\AppData\Roaming", "Roaming") ||
                SafeAppLocation(@"D:\OneDrive - School\AppData\Roaming", "Roaming") ||
                SafeAppLocation(@"D:\Windows\AppData\Local", "Local")) return false;
            var download = rules.Single(r => r.Kind == Area.Downloads);
            var now = DateTime.UtcNow;
            return Allowed(download, "demo.zip.crdownload", now.AddDays(-31), now, false) &&
                !Allowed(download, "demo.zip.crdownload", now.AddDays(-29), now, false) &&
                !Allowed(download, "demo.zip", now.AddDays(-31), now, false);
        }
    }
}
