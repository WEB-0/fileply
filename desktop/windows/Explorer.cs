using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

namespace Fileply
{
    // Only query the selected count until the user presses the shortcut.
    sealed partial class Explorer : IDisposable
    {
        [StructLayout(LayoutKind.Sequential)]
        struct GuiThread
        {
            internal int size, flags;
            internal IntPtr active, focus, capture, menuOwner, moveSize, caret;
            internal Rectangle bounds;
        }

        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint thread, ref GuiThread state);
        [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr window);
        [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int count);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll")] static extern bool IsChild(IntPtr parent, IntPtr window);

        static string WindowClass(IntPtr hwnd)
        {
            var text = new StringBuilder(128);
            return GetClassName(hwnd, text, text.Capacity) > 0 ? text.ToString() : "";
        }

        internal static bool ListFocus(string role, bool editing)
        {
            return !editing && (role == "DirectUIHWND" || role == "SysListView32" || role == "SHELLDLL_DefView");
        }

        // The ancestor check excludes navigation trees, address and search boxes, and
        // other applications. An inline rename editor has focus instead of the list.
        static IntPtr FocusedView(out bool desktop)
        {
            IntPtr main = GetForegroundWindow();
            string top = WindowClass(main);
            desktop = top == "WorkerW" || top == "Progman";
            if (!desktop && top != "CabinetWClass" && top != "ExploreWClass") return IntPtr.Zero;
            var state = new GuiThread { size = Marshal.SizeOf(typeof(GuiThread)) };
            if (!GetGUIThreadInfo(0, ref state) || state.active != main || state.focus == IntPtr.Zero ||
                !ListFocus(WindowClass(state.focus), state.caret != IntPtr.Zero || (state.flags & 30) != 0))
                return IntPtr.Zero;
            for (IntPtr w = state.focus; w != main && w != IntPtr.Zero; w = GetParent(w))
                if (WindowClass(w) == "SHELLDLL_DefView" && IsWindowVisible(w) && IsChild(main, w)) return w;
            return IntPtr.Zero;
        }

        // Slot order follows exdisp.h and shobjidl_core.h. Unused members are
        // placeholders; the only invoked methods are the declared typed methods.
        [ComImport, Guid("85CB6900-4D95-11CF-960C-0080C7F4EE85"), InterfaceType(ComInterfaceType.InterfaceIsDual)]
        interface IShellWindows
        {
            int Count { get; }
            [return:MarshalAs(UnmanagedType.IDispatch)] object Item([MarshalAs(UnmanagedType.Struct)] object index);
            void NewEnum(); void Register(); void RegisterPending(); void Revoke(); void OnNavigate(); void OnActivated();
            [return:MarshalAs(UnmanagedType.IDispatch)] object FindWindowSW(
                [In,MarshalAs(UnmanagedType.Struct)] ref object location,
                [In,MarshalAs(UnmanagedType.Struct)] ref object root, int type, out int hwnd, int options);
        }

        [ComImport, Guid("6D5140C1-7436-11CE-8034-00AA006009FA"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IServiceProvider
        {
            void QueryService(ref Guid service, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IShellBrowser browser);
        }

        [ComImport, Guid("000214E2-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IShellBrowser
        {
            void GetWindow(); void ContextSensitiveHelp(); void InsertMenusSB(); void SetMenuSB(); void RemoveMenusSB();
            void SetStatusTextSB(); void EnableModelessSB(); void TranslateAcceleratorSB(); void BrowseObject();
            void GetViewStateStream(); void GetControlWindow(); void SendControlMsg();
            void QueryActiveShellView(out IShellView view);
        }

        [ComImport, Guid("000214E3-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IShellView { void GetWindow(out IntPtr window); }

        [ComImport, Guid("CDE725B0-CCC9-4519-917E-325D72FAB4CE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IFolderView
        {
            void GetCurrentViewMode(); void SetCurrentViewMode(); void GetFolder(); void Item();
            void ItemCount(uint flags, out int count);
            void Items(uint flags, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IShellItemArray items);
        }

        [ComImport, Guid("B63EA76D-1F85-456F-A19C-48159EFA858B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IShellItemArray
        {
            void BindToHandler(); void GetPropertyStore(); void GetPropertyDescriptionList(); void GetAttributes();
            void GetCount(out uint count);
            void GetItemAt(uint index, out IShellItem item);
        }

        [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IShellItem
        {
            void BindToHandler(); void GetParent();
            void GetDisplayName(uint format, [MarshalAs(UnmanagedType.LPWStr)] out string path);
        }

        static void Release(object value)
        {
            if (value != null && Marshal.IsComObject(value)) Marshal.ReleaseComObject(value);
        }

        static IShellView MatchView(object item, IntPtr target, bool diagnostic = false)
        {
            IShellBrowser browser = null;
            IShellView candidate = null;
            try
            {
                Guid service = new Guid("4C96BE40-915C-11CF-99D3-00AA004AE837");
                Guid iid = typeof(IShellBrowser).GUID;
                ((IServiceProvider)item).QueryService(ref service, ref iid, out browser);
                browser.QueryActiveShellView(out candidate);
                IntPtr hwnd;
                candidate.GetWindow(out hwnd);
                // Win11 can have multiple tabs with identical top-level HWNDs.
                // Never decide by an Explorer title, path or top-level window alone.
                if (diagnostic)
                {
                    int n;
                    ((IFolderView)candidate).ItemCount(1, out n);
                    if (hwnd == IntPtr.Zero || n < 0) throw new InvalidOperationException();
                }
                else if (hwnd != target) return null;
                var keep = candidate;
                candidate = null;
                return keep;
            }
            catch (COMException) { if (diagnostic) throw; return null; }
            catch (InvalidCastException) { if (diagnostic) throw; return null; }
            finally { Release(candidate); Release(browser); Release(item); }
        }

        static IShellView Find(IntPtr target, bool desktop)
        {
            var type = Type.GetTypeFromCLSID(new Guid("9BA05972-F6A8-11CF-A442-00A0C90A8F39"));
            var windows = (IShellWindows)Activator.CreateInstance(type);
            try
            {
                if (desktop)
                {
                    object location = null, root = null;
                    int hwnd;
                    var item = windows.FindWindowSW(ref location, ref root, 8, out hwnd, 1);
                    return item == null ? null : MatchView(item, target);
                }
                int count = windows.Count;
                for (int i = 0; i < count; i++)
                {
                    object item = windows.Item(i);
                    if (item == null) continue;
                    var found = MatchView(item, target);
                    if (found != null) return found;
                }
                return null;
            }
            finally { Release(windows); }
        }

        IShellView view;
        IntPtr owner;
        int lastMiss;

        internal bool Ready()
        {
            bool desktop;
            var target = FocusedView(out desktop);
            if (owner != target) Dispose();
            if (target == IntPtr.Zero) return false;
            if (view == null)
            {
                // A shell view can be visible before it is exposed by ShellWindows.
                // Avoid enumerating every tab on every tick for an unsupported view.
                if (owner == target && unchecked((uint)(Environment.TickCount - lastMiss)) < 400u) return false;
                view = Find(target, desktop);
                owner = target;
                if (view == null) { lastMiss = Environment.TickCount; return false; }
            }
            int count;
            ((IFolderView)view).ItemCount(1, out count); // SVGIO_SELECTION
            return count > 0 && StillFocused();
        }

        internal bool StillFocused()
        {
            bool desktop;
            return view != null && owner == FocusedView(out desktop);
        }

        internal string[] Files()
        {
            if (!StillFocused()) return null;
            IShellItemArray items = null;
            try
            {
                Guid iid = typeof(IShellItemArray).GUID;
                ((IFolderView)view).Items(0x80000001u, ref iid, out items); // SELECTION | FLAG_VIEWORDER
                if (items == null) return null;
                uint count;
                items.GetCount(out count);
                if (count == 0) return null;
                if (count > 4096) throw new ArgumentException("선택한 파일이 너무 많아요. 여러 번 나누어 열어 주세요.");
                var files = new string[count];
                for (uint i = 0; i < count; i++)
                {
                    if (i != 0 && i % 32 == 0 && !StillFocused()) return null;
                    IShellItem item = null;
                    try
                    {
                        items.GetItemAt(i, out item);
                        item.GetDisplayName(0x80058000u, out files[i]); // SIGDN_FILESYSPATH
                        if (!Browser.Supported(files[i]) || !File.Exists(files[i]))
                            throw new ArgumentException("PDF, 한글, 사진 등 지원하는 파일만 선택하세요. 폴더나 가상 항목은 열 수 없어요.");
                    }
                    finally { Release(item); }
                }
                return StillFocused() ? files : null;
            }
            finally { Release(items); }
        }

        public void Dispose()
        {
            Release(view);
            owner = IntPtr.Zero;
            view = null;
        }
    }
}
