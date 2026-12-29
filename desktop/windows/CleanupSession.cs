using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

namespace Fileply
{
    sealed partial class Cleanup
    {
        [StructLayout(LayoutKind.Sequential)]
        struct FileIdentity
        {
            internal ulong Volume, Low, High;
        }
        sealed class Review
        {
            internal FileIdentity File, Parent;
            internal FileIdentity? RestoreTo;
        }
        [DllImport("kernel32.dll", EntryPoint = "GetFileInformationByHandleEx", SetLastError = true)]
        static extern bool ReadIdentity(SafeFileHandle file, int kind, out FileIdentity info, uint length);
        [DllImport("kernel32.dll", EntryPoint = "GetFileInformationByHandleEx", SetLastError = true)]
        static extern bool ReadDetails(SafeFileHandle file, int kind, IntPtr data, uint length);
        static FileIdentity Identity(SafeFileHandle file)
        {
            FileIdentity id;
            const int FileIdInfo = 18;
            if (!ReadIdentity(file, FileIdInfo, out id, (uint)Marshal.SizeOf(typeof(FileIdentity))) ||
                (id.Low == 0 && id.High == 0)) throw new IOException();
            return id;
        }

        static bool SingleDataStream(SafeFileHandle file, long size)
        {
            const int FileStandardInfo = 1, FileStreamInfo = 7;
            var buffer = Marshal.AllocHGlobal(128);
            try
            {
                // Query only metadata. Reject delete-pending objects and named streams.
                return ReadDetails(file, FileStandardInfo, buffer, 24) &&
                    Marshal.ReadInt64(buffer, 8) == size && Marshal.ReadInt32(buffer, 16) == 1 &&
                    Marshal.ReadByte(buffer, 20) == 0 && Marshal.ReadByte(buffer, 21) == 0 &&
                    ReadDetails(file, FileStreamInfo, buffer, 128) && Marshal.ReadInt32(buffer) == 0 &&
                    Marshal.ReadInt32(buffer, 4) == 14 && Marshal.ReadInt64(buffer, 8) == size &&
                    Marshal.PtrToStringUni(IntPtr.Add(buffer, 24), 7) == "::$DATA";
            }
            finally { Marshal.FreeHGlobal(buffer); }
        }
        // A metadata-only handle pins the original file object against file-ID reuse.
        // Its sharing mode allows the user to inspect, move or edit held files.
        // No receipt is persisted or reconstructed from a name on disk.
        sealed class HeldFile
        {
            internal Rule Group;
            internal SafeFileHandle Pin;
            internal Stamp File, Parent;
            internal FileIdentity ID, DirectoryID;
            internal long ChangeTime;
        }
        readonly Dictionary<string,HeldFile> receipts = new Dictionary<string,HeldFile>(StringComparer.Ordinal);

        [StructLayout(LayoutKind.Sequential)]
        struct BasicInfo
        {
            internal long Creation, Access, Written, Changed;
            internal uint Attributes;
        }

        [DllImport("kernel32.dll", SetLastError=true)]
        static extern bool GetFileInformationByHandleEx(SafeFileHandle handle, int kind, out BasicInfo info, uint length);

        static long ChangeTime(SafeFileHandle file)
        {
            BasicInfo info;
            const int FileBasicInfo = 0;
            if (!GetFileInformationByHandleEx(file, FileBasicInfo, out info, (uint)Marshal.SizeOf(typeof(BasicInfo))) ||
                info.Changed <= 0) throw new IOException();
            return info.Changed;
        }

        static bool AtPath(SafeFileHandle file, string path, bool exactName = false)
        {
            var final = new StringBuilder(512);
            uint count = GetFinalPathNameByHandle(file, final, (uint)final.Capacity, 0);
            if (count == 0 || count >= final.Capacity) return false;
            string actual = final.ToString();
            return String.Equals(actual, @"\\?\" + path, StringComparison.OrdinalIgnoreCase) &&
                (!exactName || actual.EndsWith(@"\" + Path.GetFileName(path), StringComparison.Ordinal));
        }

        static bool SameObject(Stamp a, Stamp b)
        {
            return a.KnownIdentity && a.Volume == b.Volume &&
                a.IdHigh == b.IdHigh && a.IdLow == b.IdLow &&
                a.CreationHigh == b.CreationHigh && a.CreationLow == b.CreationLow;
        }

        void Remember(Item original, Review review, SafeFileHandle moved, string path, FolderLease folder)
        {
            Release(path);
            SafeFileHandle pin = null;
            try
            {
                if (original.Group.Kind == Area.Downloads || receipts.Count >= MaxListed * (SeparateRoaming ? 2 : 1) ||
                    !String.Equals(new DriveInfo(Path.GetPathRoot(path)).DriveFormat, "NTFS", StringComparison.OrdinalIgnoreCase)) return;
                // Open the destination while the handle used to rename it is still exclusive.
                pin = Open(path, false, false, true, true);
                Stamp parent, stamp = Inspect(pin);
                // NTFS can tunnel a previous destination's creation time onto a renamed file.
                // Allow that difference only across this exclusive rename. Both live handles
                // must identify the reviewed file and agree on the complete post-rename stamp.
                var expected = original.File;
                expected.CreationLow = stamp.CreationLow;
                expected.CreationHigh = stamp.CreationHigh;
                if (!folder.Valid(Path.GetDirectoryName(path)) || !GetFileInformationByHandle(folder.Leaf, out parent) ||
                    !Identity(moved).Equals(review.File) || !Identity(pin).Equals(review.File) ||
                    !expected.Equals(stamp) || !Inspect(moved).Equals(stamp) || ChangeTime(moved) != ChangeTime(pin)) return;
                receipts.Add(path, new HeldFile { Pin = pin, Group = original.Group, Parent = parent,
                    File = stamp, ID = review.File, DirectoryID = Identity(folder.Leaf), ChangeTime = ChangeTime(pin) });
                pin = null;
            }
            catch (Exception e) when (Inaccessible(e)) { /* Restore only. */ }
            finally { pin?.Dispose(); }
        }

        HeldFile CheckReceipt(string path, Rule rule, Stamp reviewed, FolderLease folder, SafeFileHandle file)
        {
            HeldFile receipt;
            if (!receipts.TryGetValue(path, out receipt)) return null;
            try
            {
                Stamp parent;
                if (rule == receipt.Group && receipt.File.Equals(reviewed) && AtPath(folder.Leaf, Path.GetDirectoryName(path)) &&
                    GetFileInformationByHandle(folder.Leaf, out parent) && SameObject(receipt.Parent, parent) &&
                    AtPath(receipt.Pin, path, true) && AtPath(file, path, true) &&
                    Identity(folder.Leaf).Equals(receipt.DirectoryID) && Identity(receipt.Pin).Equals(receipt.ID) &&
                    Identity(file).Equals(receipt.ID) &&
                    Inspect(receipt.Pin).Equals(reviewed) && Inspect(file).Equals(reviewed) &&
                    ChangeTime(receipt.Pin) == receipt.ChangeTime && ChangeTime(file) == receipt.ChangeTime) return receipt;
            }
            catch (Exception e) when (Inaccessible(e)) { }
            Release(path);
            return null;
        }

        internal bool Eligible(Item item)
        {
            lock (operation) return EligibleCore(item);
        }
        bool EligibleCore(Item item)
        {
            HeldFile receipt;
            if (!Issued(item) || !item.Held || item.Group.Kind == Area.Downloads || item.Receipt == null ||
                !receipts.TryGetValue(item.Path, out receipt) || receipt.ChangeTime != item.Changed || !SameObject(receipt.Parent, item.Parent) ||
                receipt != item.Receipt || receipt.Group != item.Group || !receipt.File.Equals(item.File)) return false;
            var name = Path.GetFileName(item.Original);
            return Allowed(item.Group, name, item.File.Modified, DateTime.UtcNow, true) &&
                item.Original == Path.Combine(DirectoryFor(item.Group, false), name) &&
                item.Path == Path.Combine(DirectoryFor(item.Group, true), name + Suffix);
        }
        internal static bool Confirmed(string text) { return String.Equals(text, "삭제", StringComparison.Ordinal); }

        internal List<Item> EraseSelected(Item[] selected, string text, CancellationToken token)
        {
            lock (operation) return EraseReviewed(selected, text, token);
        }

        List<Item> EraseReviewed(Item[] selected, string text, CancellationToken token)
        {
            var erased = new List<Item>();
            if (disposed || !SafeSelection(selected) || !Confirmed(text) || token.IsCancellationRequested ||
                !Array.TrueForAll(selected, EligibleCore)) return erased;
            foreach (var item in selected)
            {
                if (token.IsCancellationRequested) break;
                try
                {
                    Review review;
                    if (!EligibleCore(item) || !reviews.TryGetValue(item, out review) || item.Group.InUse()) continue;
                    using (var home = HomeLease(item.Group.Roaming && SeparateRoaming))
                    using (var folder = new FolderLease(DirectoryFor(item.Group, true), false, true))
                    using (var file = Open(item.Path, false, true, ownerCheck: true))
                    {
                        if (CheckReceipt(item.Path, item.Group, item.File, folder, file) != item.Receipt ||
                            !CleanLocation(item.Group, true) || !MatchesReview(item, review, folder, file) ||
                            disposed || token.IsCancellationRequested) continue;
                        // FILE_DISPOSITION_INFO.DeleteFile (BOOLEAN). Only this exclusive,
                        // verified handle is marked. No shell or path-based fallback.
                        const int FileDispositionInfo = 4;
                        if (!SetFileInformationByHandle(file, FileDispositionInfo, new byte[] { 1 }, 1)) continue;
                        Release(item.Path);
                        reviews.Remove(item);
                    }
                    erased.Add(item);
                }
                catch (Exception e) when (Inaccessible(e)) { /* Leave in holding. */ }
            }
            return erased;
        }
        void Release(string path)
        {
            HeldFile entry;
            if (receipts.TryGetValue(path, out entry))
            {
                receipts.Remove(path);
                entry.Pin.Dispose();
            }
        }
        public void Dispose()
        {
            disposed = true;
            lock (operation)
            {
                foreach (var entry in receipts.Values) entry.Pin.Dispose();
                receipts.Clear();
            }
        }
    }
}
