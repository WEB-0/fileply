# Standalone dxf2dwg

GNU LibreDWG 0.15, Copyright Free Software Foundation, Inc. and contributors.
Distributed under GPL-3.0-or-later, without warranty. See [COPYING](COPYING).

Download the [complete corresponding upstream source](https://ftp.gnu.org/gnu/libredwg/libredwg-0.15.tar.gz).
No source changes. [BUILD.sh](BUILD.sh) contains the checksum, configuration and linker flags.
Activate [Emscripten 7.0.5](https://github.com/emscripten-core/emscripten/releases/tag/7.0.5)
and run the build script from a temporary directory. The optional library probe is disabled for cross compilation.
The command runs in an isolated worker and exchanges files through a virtual directory.
