"""Images you paste or drop into Workbench (screenshots for a chat or a review comment). Each is kept once in
data/images, named by its content, so a message only carries its id; Claude gets the image itself when the message
is sent."""

import base64
import hashlib
import os
import re

TYPES = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp'}
MEDIA_TYPES = {extension: media for media, extension in TYPES.items()}
DATA_URL = re.compile(r'^data:(image/[a-z]+);base64,(.+)$', re.DOTALL)
IMAGE_ID = re.compile(r'^[0-9a-f]{40}\.(png|jpg|gif|webp)$')
MAX_BYTES = 5 * 1024 * 1024  # Claude takes images up to 5 MB; the page scales screenshots down well below this


class ImageError(Exception):
    pass


class Images:
    def __init__(self, folder):
        self.folder = folder
        os.makedirs(folder, exist_ok=True)

    def save(self, data_url):
        """Keeps an image sent as a data: URL and returns { id, mediaType }."""
        found = DATA_URL.match(data_url or '')
        if not found or found.group(1) not in TYPES:
            raise ImageError('Only PNG, JPEG, GIF and WebP images can be added.')
        try:
            data = base64.b64decode(found.group(2), validate=True)
        except ValueError:
            raise ImageError("That image couldn't be read.")
        if len(data) > MAX_BYTES:
            raise ImageError('That image is over 5 MB, which is more than Claude takes.')
        image_id = f'{hashlib.sha1(data).hexdigest()}.{TYPES[found.group(1)]}'
        path = os.path.join(self.folder, image_id)
        if not os.path.exists(path):
            with open(path, 'wb') as file:
                file.write(data)
        return {'id': image_id, 'mediaType': found.group(1)}

    def read(self, image_id):
        """(bytes, media type) of a kept image."""
        if not IMAGE_ID.match(image_id or ''):
            raise ImageError('No such image.')
        try:
            with open(os.path.join(self.folder, image_id), 'rb') as file:
                return file.read(), MEDIA_TYPES[image_id.rsplit('.', 1)[1]]
        except OSError:
            raise ImageError('No such image.')

    def blocks(self, image_ids):
        """The images as content blocks for a message to Claude, skipping any that are gone."""
        found = []
        for image_id in image_ids or []:
            try:
                data, media_type = self.read(image_id)
            except ImageError:
                continue
            found.append({'type': 'image', 'source': {'type': 'base64', 'media_type': media_type,
                                                      'data': base64.b64encode(data).decode('ascii')}})
        return found

    @staticmethod
    def clean(image_ids):
        """Only well-formed ids, at most 20 of them."""
        return [i for i in (image_ids or []) if isinstance(i, str) and IMAGE_ID.match(i)][:20]
