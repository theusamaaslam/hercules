//go:build !unix

package evidence

// syncDir does nothing here: Windows does not support fsync on a directory
// handle (FlushFileBuffers fails on it), and the blob file itself was already
// synced by the caller before the rename.
func syncDir(path string) error { return nil }
