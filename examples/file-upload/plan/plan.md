# Uploading files

## Use
- **U1** A user uploads several files at once.
- **U2** The user can cancel an upload.
- **U3** An upload can be so slow that it is still running after an hour.
- **U4** The request that carries the file can die while its upload is running.
- **U5** The cleanup job can die between two uploads. The rest of its list is forgotten then.

## Criteria
- **AC1** When an upload begins, it takes one place of the quota, and its request starts to send the file. An upload that is running or finished does not begin again, and neither does one whose request is still there or that is on the list of the cleanup job.
- **AC2** The request writes the file to the disk.
- **AC3** When the file is written and the upload is still running, the upload is finished and the user reads that. If it was cancelled or has expired in the meantime, the request deletes the file.
- **AC4** When the user cancels an upload that is running, its file goes away and its place is given back. Nothing else can be cancelled.
- **AC5** An upload that is running for more than an hour looks abandoned.
- **AC6** The cleanup job reads a list of all uploads that look abandoned. While it has one, it reads no new one.
- **AC7** It takes the uploads on its list one after the other and looks at each one again. Only if it is still running, the job marks it as expired, deletes its file and gives its place back.

## Promises
- **P1** An upload that the user saw as finished is never taken away.
- **P2** An upload takes one place of the quota while it is running or finished, and gives it back exactly once after that.
- **P3** No file is left on the disk that belongs to no upload.
