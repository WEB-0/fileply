using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;

namespace Fileply
{
    static partial class CleanupDisk
    {
        // --windows-test calls this on the isolated directory containing the three
        // synthetic "Fileply test" documents created by TestWindows.
        internal static bool CheckFixture(string scratch)
        {
            var reader = new Reader(new Profiles(Path.Combine(scratch, "Mock", "Account")),
                ReadFolder, CancellationToken.None);
            reader.Measure(scratch);
            var result = reader.Result;
            return result.Files == 3 && result.Bytes == 36 && result.Failed == 0 &&
                result.Areas.Count == 1 && result.Areas[0].Files == 3 && result.Folders.Count == 0 &&
                result.Largest.Count == 0;
        }

        // Pure tests run without calling DriveInfo, the registry or any filesystem API.
        internal static bool CheckRules()
        {
            const FileAttributes folder = FileAttributes.Directory, file = FileAttributes.Normal;
            foreach (var blocked in new[] { ".", "..", "a/b", @"..\b", "x:y", "file. ", "bad\u202e.jpg",
                "System Volume Information", "$Recycle.Bin", "OneDrive - school", "Fileply 보관함",
                "VibeVersionArchive", "CleanupHold", "Credentials", ".ssh", "Windows.old", "NTUSER.DAT" })
                if (Allowed(blocked, folder)) return false;
            foreach (var flag in new[] { FileAttributes.ReparsePoint, FileAttributes.Encrypted, FileAttributes.Offline,
                FileAttributes.Device, (FileAttributes)0x00040000, (FileAttributes)0x00400000 })
                if (Allowed("test", folder | flag) || Allowed("test", file | flag)) return false;
            if (Allowed("secret", FileAttributes.Hidden) || Allowed("test.fphold", file) ||
                Allowed("secret", folder | FileAttributes.Hidden) || Allowed("private", folder | FileAttributes.System)) return false;

            const string root = "mock", second = "second";
            var me = Path.Combine(root, "Users", "current");
            var profiles = new Profiles(me);
            profiles.Other.Add(Path.Combine(second, "MovedAccount"));
            var tree = new Dictionary<string, Entry[]> {
                { root, new[] { new Entry("Users", folder), new Entry("Program Files", folder),
                    new Entry("Windows", folder), new Entry("ProgramData", folder | FileAttributes.Hidden),
                    new Entry("Junction", folder | FileAttributes.ReparsePoint), new Entry("Denied", folder),
                    new Entry("Offline", folder | FileAttributes.Offline), new Entry("ok", file, 1) } },
                { me, new[] { new Entry("AppData", folder | FileAttributes.Hidden), new Entry("movie", file, LargeFile),
                    new Entry("OneDrive", folder), new Entry("Fileply 보관함", folder) } },
                { Path.Combine(me, "AppData"), new[] { new Entry("Local", folder) } },
                { Path.Combine(me, "AppData", "Local"), new[] { new Entry("Editor", folder) } },
                { Path.Combine(me, "AppData", "Local", "Editor"), new[] { new Entry("screens", file, 2) } },
                { Path.Combine(root, "Program Files"), new[] { new Entry("Tool", folder) } },
                { Path.Combine(root, "Program Files", "Tool"), new[] { new Entry("app", file, LargeFile + 1) } },
                { Path.Combine(root, "ProgramData"), new[] { new Entry("db", file, 4) } },
                { Path.Combine(root, "Windows"), new[] { new Entry("config", folder), new Entry("system", file, 8) } },
                { second, new[] { new Entry("MovedAccount", folder), new Entry("Users", folder), new Entry("ok", file, 16) } }
            };
            Func<string, string, IEnumerable<Entry>> inspect = (path, account) => {
                if (path == profiles.Parent && account == me) return new[] { new Entry("current", folder) };
                if (path == Path.Combine(root, "Denied")) throw new UnauthorizedAccessException();
                return tree[path]; // Unexpected descents, including other profiles, fail the test.
            };
            var reader = new Reader(profiles, inspect, CancellationToken.None);
            reader.Measure(root);
            reader.Measure(second);
            var result = reader.Result;
            if (result.Files != 7 || result.Bytes != 2 * LargeFile + 32 || result.Failed != 1 ||
                result.Excluded != 7 || result.Areas.Count != 7 || result.Areas.Sum(a => a.Bytes) != result.Bytes ||
                result.Areas.Single(a => a.Area == Apps).Bytes != LargeFile + 1 ||
                result.Areas.Single(a => a.Area == SystemArea).Bytes != 8 ||
                result.Areas.Single(a => a.Area == LocalApps).Bytes != 2 ||
                result.Components.Count != 2 || result.Components.First().Name != Path.Combine(root, "Program Files", "Tool") ||
                result.Components.Last().Name != Path.Combine(me, "AppData", "Local", "Editor") ||
                result.Folders.First().Name != me || result.Folders.First().Bytes != LargeFile + 2 ||
                result.Largest.Count != 2 || result.Largest.First().Bytes != LargeFile + 1) return false;

            var limited = new Reader(profiles, inspect, CancellationToken.None);
            limited.Measure(root, 3);
            limited.Measure(second, 3);
            if (limited.Result.Limited.Count != 1 || limited.Result.Limited[0] != root ||
                limited.Result.Visited != 6 || limited.Result.Bytes != 16) return false;
            var stopped = new Reader(profiles, inspect, new CancellationToken(true));
            stopped.Measure("unreachable");
            if (!stopped.Result.Stopped || stopped.Result.Visited != 0) return false;
            var deep = new Reader(profiles, (path, account) => new[] { new Entry("d", folder) }, CancellationToken.None);
            deep.Measure(root);
            if (deep.Result.TooDeep != 1 || deep.Result.Visited != MaxDepth + 1) return false;
            var many = new Reader(profiles, (path, account) =>
                Enumerable.Range(0, MaxRows + 10).Select(i => new Entry("f" + i, file, LargeFile + i)),
                CancellationToken.None);
            many.Measure(root);
            return many.Result.Largest.Count == MaxRows && many.Result.Largest.Last().Bytes == LargeFile + 10;
        }
    }
}
