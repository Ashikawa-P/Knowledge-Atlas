package main

import (
 "fmt"
 "os"
 "os/exec"
 "path/filepath"
 "runtime"
)

func main() {
 executable, err := os.Executable()
 if err != nil { fail(err) }
 root := filepath.Dir(executable)
 if err := os.Chdir(root); err != nil { fail(err) }
 py := filepath.Join(root, "runtime", "bin", "python3")
 if runtime.GOOS == "windows" { py=filepath.Join(root,"runtime","python.exe") }
 args := append([]string{"-B", "-X", "utf8", filepath.Join(root,"server.py")}, os.Args[1:]...)
 if _,err:=os.Stat(py);err!=nil{
  if runtime.GOOS=="windows"{py="py";args=append([]string{"-3"},args...)}else{py="python3"}
 }
 cmd := exec.Command(py,args...)
 cmd.Dir=root;cmd.Stdin=os.Stdin;cmd.Stdout=os.Stdout;cmd.Stderr=os.Stderr
 if err:=cmd.Run();err!=nil{fail(err)}
}
func fail(err error){
 fmt.Fprintln(os.Stderr,"Knowledge Atlas:",err)
 if runtime.GOOS=="windows"{fmt.Fprintln(os.Stderr,"Enter zum Beenden.");fmt.Scanln()}
 os.Exit(1)
}
