from pathlib import Path
import ctypes,struct,msvcrt,sys
root=Path(__file__).resolve().parents[1]
data=(root/'tests/fixtures/sample.mp4').read_bytes()
p=0;moov=None
while p<len(data):
    size,kind=struct.unpack_from('>I4s',data,p)
    if kind==b'moov':moov=p;break
    if size<8:raise ValueError('Invalid fixture box')
    p+=size
assert moov is not None
path=root/'tests/fixtures/large-sparse.mp4'
with path.open('wb') as out:
    handle=msvcrt.get_osfhandle(out.fileno());returned=ctypes.c_ulong()
    success=ctypes.windll.kernel32.DeviceIoControl(ctypes.c_void_p(handle),0x900c4,None,0,None,0,ctypes.byref(returned),None)
    if not success:raise OSError('Could not enable sparse allocation; refusing to allocate a multi-gigabyte fixture')
    out.write(data[:moov]);free_size=5*1024**3
    out.write(struct.pack('>I4sQ',1,b'free',free_size));out.seek(moov+free_size);out.write(data[moov:])
print('Created sparse MP4 fixture:',path.stat().st_size,'logical bytes')
