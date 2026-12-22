// RoomTrace's own JSON layout. NOT WRITTEN YET: the layout is unpublished and no
// real file has been seen. Until then this reader accepts nothing, and a RoomTrace
// file is read only if it contains Apple's layout (see apple-captured-room.js).
export const roomtrace = {
  name: 'RoomTrace',
  find: () => null,
  read: () => ({ walls: [] }),
};
